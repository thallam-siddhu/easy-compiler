
import os
import sys
import time
import signal
import tempfile
import threading
import subprocess
from pathlib import Path

import requests
from flask import Flask, jsonify, request, send_from_directory
from flask_socketio import SocketIO, emit
from flask_limiter import Limiter
from flask_limiter.util import get_remote_address

ROOT = Path(__file__).resolve().parent
FRONTEND_FOLDER = ROOT / "frontend"

APP_ENV = os.getenv("APP_ENV", "development").lower()
RUNNER_MODE = os.getenv(
    "RUNNER_MODE",
    "local" if APP_ENV == "development" else "judge0"
).lower()

LOCAL_EXECUTION_ENABLED = (
    RUNNER_MODE == "local" and APP_ENV != "production"
)

JUDGE0_URL = os.getenv(
    "JUDGE0_URL", "https://ce.judge0.com"
).rstrip("/")
JUDGE0_AUTH_TOKEN = os.getenv("JUDGE0_AUTH_TOKEN")

# JDoodle WebSocket configuration
JDOODLE_CLIENT_ID = os.getenv("JDOODLE_CLIENT_ID")
JDOODLE_CLIENT_SECRET = os.getenv("JDOODLE_CLIENT_SECRET")
JDOODLE_TOKEN_URL = "https://api.jdoodle.com/v1/auth-token"

AI_API_KEY = os.getenv("AI_API_KEY")
AI_BASE_URL = os.getenv(
    "AI_BASE_URL", "https://api.openai.com/v1"
).rstrip("/")
AI_MODEL = os.getenv("AI_MODEL", "gpt-4o-mini")

MAX_CODE_BYTES = 50_000
MAX_INPUT_BYTES = 10_000
MAX_OUTPUT_BYTES = 200_000
MAX_ACTIVE_SESSIONS = 3

app = Flask(
    __name__,
    static_folder=str(FRONTEND_FOLDER),
    static_url_path=""
)
app.config["MAX_CONTENT_LENGTH"] = 100 * 1024
app.config["SECRET_KEY"] = os.getenv(
    "FLASK_SECRET_KEY", "change-this-development-secret"
)

limiter = Limiter(
    get_remote_address,
    app=app,
    default_limits=[],
    storage_uri="memory://"
)

cors_origins = os.getenv("CORS_ORIGINS")

socketio = SocketIO(
    app,
    cors_allowed_origins=(
        cors_origins.split(",") if cors_origins else None
    ),
    async_mode="threading"
)

LANGUAGES = {
    "python": {"id": 71, "ext": ".py"},
    "c": {"id": 50, "ext": ".c"},
    "cpp": {"id": 54, "ext": ".cpp"},
    "java": {"id": 62, "ext": ".java"},
    "javascript": {"id": 63, "ext": ".js"},
    "csharp": {"id": 51, "ext": ".cs"},
    "go": {"id": 60, "ext": ".go"},
    "php": {"id": 68, "ext": ".php"},
    "ruby": {"id": 72, "ext": ".rb"},
    "rust": {"id": 73, "ext": ".rs"},
    "typescript": {"id": 74, "ext": ".ts"},
}

sessions = {}
sessions_lock = threading.Lock()


def child_environment():
    """Use UTF-8 for child processes, especially Python on Windows."""
    env = os.environ.copy()
    env["PYTHONUTF8"] = "1"
    env["PYTHONIOENCODING"] = "utf-8"
    env["PYTHONUNBUFFERED"] = "1"
    env["LANG"] = "C.UTF-8"
    env["LC_ALL"] = "C.UTF-8"
    return env


def judge0_headers():
    headers = {"Content-Type": "application/json"}

    if JUDGE0_AUTH_TOKEN:
        headers["X-Auth-Token"] = JUDGE0_AUTH_TOKEN

    return headers


def json_error(message, code=400):
    return jsonify({"error": message}), code


def validate_code(language, code):
    if language not in LANGUAGES:
        return "Unsupported programming language."

    if not isinstance(code, str) or not code.strip():
        return "Please enter your program."

    if len(code.encode("utf-8")) > MAX_CODE_BYTES:
        return "Code size exceeds the 50 KB limit."

    return None


@app.route("/")
def home():
    return send_from_directory(FRONTEND_FOLDER, "index.html")


@app.route("/api/health")
def health():
    return jsonify({
        "project": "Easy Compiler",
        "status": "healthy",
        "runner_mode": RUNNER_MODE,
        "interactive_local_enabled": LOCAL_EXECUTION_ENABLED,
        "ai_configured": bool(AI_API_KEY),
        "jdoodle_configured": bool(
            JDOODLE_CLIENT_ID and JDOODLE_CLIENT_SECRET
        ),
    })


# Securely request a temporary JDoodle token.
# The client secret is never sent to the browser.
@app.route("/api/jdoodle/token", methods=["POST"])
@limiter.limit("10 per minute")
def jdoodle_token():
    if not JDOODLE_CLIENT_ID or not JDOODLE_CLIENT_SECRET:
        app.logger.error("JDoodle credentials are missing.")
        return json_error(
            "JDoodle is not configured on the server.",
            503
        )

    try:
        response = requests.post(
            JDOODLE_TOKEN_URL,
            json={
                "clientId": JDOODLE_CLIENT_ID,
                "clientSecret": JDOODLE_CLIENT_SECRET,
            },
            headers={"Content-Type": "application/json"},
            timeout=(5, 15)
        )

        response.raise_for_status()

        token = response.text.strip()

        if not token:
            app.logger.error("JDoodle returned an empty token.")
            return json_error(
                "JDoodle did not return an access token.",
                502
            )

        return jsonify({"token": token})

    except requests.exceptions.Timeout:
        app.logger.exception("JDoodle token request timed out.")
        return json_error(
            "JDoodle authentication timed out. Please try again.",
            504
        )

    except requests.exceptions.RequestException:
        app.logger.exception("JDoodle authentication failed.")
        return json_error(
            "Unable to authenticate with JDoodle.",
            502
        )


def explain_rule_based(language, diagnostic, code):
    message = diagnostic or "No diagnostic text was provided."

    return {
        "source": "compiler",
        "title": "Compiler or runtime diagnostic",
        "what_happened": (
            "The programming language reported the following error."
        ),
        "how_to_fix": (
            "Read the original error below. Check the reported line "
            "and the code around it."
        ),
        "beginner_tip": (
            "Start with the first error reported by the compiler."
        ),
        "diagnostic": message,
    }


@app.route("/api/run", methods=["POST"])
@limiter.limit("5 per minute")
def run_code():
    """Non-interactive Judge0 execution. Input must be supplied up-front."""
    data = request.get_json(silent=True)

    if not isinstance(data, dict):
        return json_error("Invalid request data.")

    language = data.get("language")
    code = data.get("code")
    stdin = data.get("input", "")

    error = validate_code(language, code)

    if error:
        return json_error(error)

    if not isinstance(stdin, str):
        return json_error("Invalid program input.")

    if len(stdin.encode("utf-8")) > MAX_INPUT_BYTES:
        return json_error("Input size exceeds the 10 KB limit.")

    submission = {
        "source_code": code,
        "language_id": LANGUAGES[language]["id"],
        "stdin": stdin,
        "cpu_time_limit": 2,
        "cpu_extra_time": 1,
        "wall_time_limit": 10,
        "memory_limit": 128000,
        "max_file_size": 1024,
        "max_processes_and_or_threads": 30,
        "enable_network": False,
    }

    try:
        response = requests.post(
            f"{JUDGE0_URL}/submissions/",
            params={
                "base64_encoded": "false",
                "wait": "false"
            },
            json=submission,
            headers=judge0_headers(),
            timeout=(5, 15)
        )

        response.raise_for_status()
        token = response.json().get("token")

        if not token:
            return json_error(
                "Execution service did not return a submission token.",
                502
            )

        deadline = time.monotonic() + 18

        while time.monotonic() < deadline:
            result_response = requests.get(
                f"{JUDGE0_URL}/submissions/{token}",
                params={
                    "base64_encoded": "false",
                    "fields": (
                        "stdout,stderr,compile_output,message,"
                        "status,time,memory"
                    )
                },
                headers=judge0_headers(),
                timeout=(5, 10)
            )

            result_response.raise_for_status()
            result = result_response.json()
            status = result.get("status") or {}

            if status.get("id") not in (1, 2):
                diagnostics = "\n".join(filter(None, [
                    result.get("compile_output"),
                    result.get("stderr"),
                    result.get("message")
                ]))

                output = result.get("stdout") or ""

                if diagnostics:
                    output += (
                        ("\n" if output else "") + diagnostics
                    )

                return jsonify({
                    "output": output or status.get(
                        "description",
                        "Program execution completed."
                    ),
                    "status": status.get(
                        "description", "Completed"
                    ),
                    "time": result.get("time"),
                    "memory": result.get("memory"),
                    "diagnostic": diagnostics,
                })

            time.sleep(0.4)

        return json_error(
            "Execution is taking longer than expected. Please try again.",
            504
        )

    except requests.exceptions.Timeout:
        return json_error(
            "Execution service timed out. Please try again.",
            504
        )

    except requests.exceptions.RequestException:
        app.logger.exception("Judge0 communication error")
        return json_error(
            "Unable to contact the code execution service.",
            502
        )


@app.route("/api/explain", methods=["POST"])
def explain_error():
    data = request.get_json(silent=True) or {}

    language = data.get("language", "unknown")
    diagnostic = data.get("diagnostic", "")
    code = data.get("code", "")

    if not isinstance(diagnostic, str) or not isinstance(code, str):
        return json_error("Invalid explanation request.")

    basic = explain_rule_based(language, diagnostic, code)

    if not AI_API_KEY:
        return jsonify({**basic, "ai_available": False})

    prompt = (
        "Explain this programming error to a beginner in simple English. "
        "Do not invent line numbers. Return JSON with keys title, "
        "what_happened, how_to_fix, corrected_example, beginner_tip.\n\n"
        f"Language: {language}\n"
        f"Diagnostic:\n{diagnostic[:12000]}\n"
        f"Code:\n{code[:20000]}"
    )

    try:
        import json

        response = requests.post(
            f"{AI_BASE_URL}/chat/completions",
            headers={
                "Authorization": f"Bearer {AI_API_KEY}",
                "Content-Type": "application/json"
            },
            json={
                "model": AI_MODEL,
                "temperature": 0.2,
                "response_format": {"type": "json_object"},
                "messages": [
                    {
                        "role": "system",
                        "content": (
                            "You explain programming errors to beginners."
                        )
                    },
                    {"role": "user", "content": prompt}
                ]
            },
            timeout=(5, 30)
        )

        response.raise_for_status()

        content = response.json()["choices"][0]["message"]["content"]
        ai = json.loads(content)

        return jsonify({
            "source": "ai",
            "title": ai.get("title", basic["title"]),
            "what_happened": ai.get(
                "what_happened", basic["what_happened"]
            ),
            "how_to_fix": ai.get(
                "how_to_fix", basic["how_to_fix"]
            ),
            "corrected_example": ai.get("corrected_example", ""),
            "beginner_tip": ai.get(
                "beginner_tip", basic["beginner_tip"]
            ),
            "diagnostic": diagnostic,
            "ai_available": True,
        })

    except Exception:
        app.logger.exception("AI explanation request failed")
        return jsonify({
            **basic,
            "ai_available": True,
            "ai_error": "AI explanation unavailable."
        })


def run_compiler(command, workdir, timeout):
    """Compile source and preserve compiler errors as UTF-8 text."""
    return subprocess.run(
        command,
        cwd=workdir,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=timeout,
        env=child_environment()
    )


def build_local_command(language, source, workdir):
    source = str(source)
    out = workdir / "program"

    if language == "python":
        return [sys.executable, "-X", "utf8", "-u", source]

    if language == "javascript":
        return ["node", source]

    if language == "php":
        return ["php", source]

    if language == "ruby":
        return ["ruby", source]

    if language == "go":
        return ["go", "run", source]

    if language == "c":
        exe = str(out.with_suffix(
            ".exe" if os.name == "nt" else ""
        ))

        result = run_compiler(
            ["gcc", "-std=c11", source, "-o", exe],
            workdir,
            60
        )

        if result.returncode:
            raise RuntimeError(
                result.stderr or result.stdout or "C compilation failed."
            )

        return [exe]

    if language == "cpp":
        exe = str(out.with_suffix(
            ".exe" if os.name == "nt" else ""
        ))

        result = run_compiler(
            ["g++", "-std=c++17", source, "-o", exe],
            workdir,
            60
        )

        if result.returncode:
            raise RuntimeError(
                result.stderr or result.stdout or "C++ compilation failed."
            )

        return [exe]

    if language == "java":
        result = run_compiler(
            ["javac", source],
            workdir,
            60
        )

        if result.returncode:
            raise RuntimeError(
                result.stderr or result.stdout or "Java compilation failed."
            )

        return ["java", "-cp", str(workdir), "Main"]

    if language == "rust":
        exe = str(out.with_suffix(
            ".exe" if os.name == "nt" else ""
        ))

        result = run_compiler(
            ["rustc", source, "-o", exe],
            workdir,
            60
        )

        if result.returncode:
            raise RuntimeError(
                result.stderr or result.stdout or "Rust compilation failed."
            )

        return [exe]

    if language == "typescript":
        js_out = workdir / "main.js"

        result = run_compiler(
            [
                "tsc",
                "--target", "ES2020",
                "--module", "commonjs",
                "--skipLibCheck",
                "--outDir", str(workdir),
                source
            ],
            workdir,
            60
        )

        if result.returncode:
            raise RuntimeError(
                result.stderr or result.stdout
                or "TypeScript compilation failed."
            )

        return ["node", str(js_out)]

    if language == "csharp":
        raise RuntimeError(
            "Local C# execution needs a configured .NET project. "
            "C# is not yet configured in the local interactive runner."
        )

    raise RuntimeError(
        f"Local execution is not configured for {language}."
    )


def terminate_process(proc):
    if not proc or proc.poll() is not None:
        return

    try:
        if os.name == "nt":
            subprocess.run(
                [
                    "taskkill", "/F", "/T",
                    "/PID", str(proc.pid)
                ],
                capture_output=True,
                timeout=5
            )
        else:
            os.killpg(os.getpgid(proc.pid), signal.SIGKILL)

    except Exception:
        try:
            proc.kill()
        except Exception:
            pass


def emit_terminal(sid, event, payload):
    socketio.emit(event, payload, to=sid)


def read_process_output(sid, session):
    proc = session["process"]
    total = 0

    try:
        while True:
            chunk = os.read(proc.stdout.fileno(), 1024)

            if not chunk:
                break

            output = chunk.decode("utf-8", errors="replace")
            total += len(chunk)

            if total > MAX_OUTPUT_BYTES:
                terminate_process(proc)
                emit_terminal(
                    sid,
                    "terminal_output",
                    {
                        "text": (
                            "\n[Output limit reached. Process stopped.]\n"
                        )
                    }
                )
                break

            emit_terminal(
                sid,
                "terminal_output",
                {"text": output}
            )

        return_code = proc.wait()

        emit_terminal(
            sid,
            "terminal_finished",
            {
                "return_code": return_code,
                "status": (
                    "Finished successfully"
                    if return_code == 0
                    else "Finished with errors"
                )
            }
        )

    except Exception as exc:
        emit_terminal(
            sid,
            "terminal_error",
            {"message": str(exc)}
        )

    finally:
        try:
            session["stdin"].close()
        except Exception:
            pass

        with sessions_lock:
            sessions.pop(sid, None)

        try:
            session["temp"].cleanup()
        except Exception:
            pass


@socketio.on("terminal_start")
def terminal_start(data):
    if not LOCAL_EXECUTION_ENABLED:
        emit(
            "terminal_error",
            {
                "message": (
                    "Live interactive execution is not enabled on this "
                    "server. The standard Judge0 API does not support "
                    "live input after execution starts."
                )
            }
        )
        return

    if not isinstance(data, dict):
        emit("terminal_error", {"message": "Invalid execution request."})
        return

    language = data.get("language")
    code = data.get("code")

    error = validate_code(language, code)

    if error:
        emit("terminal_error", {"message": error})
        return

    sid = request.sid

    with sessions_lock:
        if sid in sessions:
            emit(
                "terminal_error",
                {"message": "A program is already running in this terminal."}
            )
            return

        if len(sessions) >= MAX_ACTIVE_SESSIONS:
            emit(
                "terminal_error",
                {"message": "The local runner is busy. Try again shortly."}
            )
            return

    temp = tempfile.TemporaryDirectory(
        prefix="easy_compiler_"
    )
    workdir = Path(temp.name)

    source_name = (
        "Main.java"
        if language == "java"
        else "main" + LANGUAGES[language]["ext"]
    )

    source = workdir / source_name
    source.write_text(code, encoding="utf-8")

    try:
        command = build_local_command(language, source, workdir)

        kwargs = {
            "cwd": str(workdir),
            "stdin": subprocess.PIPE,
            "stdout": subprocess.PIPE,
            "stderr": subprocess.STDOUT,
            "bufsize": 0,
            "env": child_environment(),
        }

        if os.name == "nt":
            kwargs["creationflags"] = subprocess.CREATE_NEW_PROCESS_GROUP
        else:
            kwargs["start_new_session"] = True

        proc = subprocess.Popen(command, **kwargs)

        session = {
            "process": proc,
            "stdin": proc.stdin,
            "temp": temp,
            "started": time.monotonic()
        }

        with sessions_lock:
            sessions[sid] = session

        emit(
            "terminal_started",
            {"message": "Program started. Enter input when prompted."}
        )

        # No automatic execution timeout.
        socketio.start_background_task(
            read_process_output,
            sid,
            session
        )

    except Exception as exc:
        temp.cleanup()
        message = str(exc)

        emit(
            "terminal_error",
            {
                "message": message,
                "diagnostic": message
            }
        )


@socketio.on("terminal_input")
def terminal_input(data):
    sid = request.sid

    with sessions_lock:
        session = sessions.get(sid)

    if not session:
        emit(
            "terminal_error",
            {"message": "No running program is waiting for input."}
        )
        return

    value = data.get("text", "") if isinstance(data, dict) else ""

    if not isinstance(value, str):
        emit("terminal_error", {"message": "Invalid input."})
        return

    if len(value.encode("utf-8")) > MAX_INPUT_BYTES:
        emit("terminal_error", {"message": "Input is too large."})
        return

    try:
        session["stdin"].write(
            (value + "\n").encode("utf-8")
        )
        session["stdin"].flush()

    except Exception:
        emit(
            "terminal_error",
            {"message": "The program is no longer accepting input."}
        )


@socketio.on("terminal_stop")
def terminal_stop():
    sid = request.sid

    with sessions_lock:
        session = sessions.get(sid)

    if session:
        terminate_process(session["process"])

        emit(
            "terminal_finished",
            {
                "return_code": -1,
                "status": "Stopped by user"
            }
        )


@socketio.on("disconnect")
def on_disconnect():
    sid = request.sid

    with sessions_lock:
        session = sessions.get(sid)

    if session:
        terminate_process(session["process"])


if __name__ == "__main__":
    if APP_ENV == "production" and RUNNER_MODE == "local":
        raise RuntimeError(
            "Local subprocess execution must not be enabled in production."
        )

    socketio.run(
        app,
        host="127.0.0.1" if APP_ENV != "production" else "0.0.0.0",
        port=int(os.getenv("PORT", "5000")),
        debug=(APP_ENV == "development")
    )
