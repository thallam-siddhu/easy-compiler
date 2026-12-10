EASY COMPILER - UPGRADE STARTER
===============================

WHAT THIS PACKAGE DOES
- Keeps Flask and Judge0 for ordinary non-interactive submissions.
- Adds a Socket.IO terminal for interactive LOCAL execution.
- Removes the separate Custom Input box.
- Adds rule-based error explanations and optional AI explanations.
- Uses Monaco Editor in the browser.

IMPORTANT SECURITY LIMITATION
-----------------------------
Local interactive execution launches programs on the computer running Flask.
It is intended only for your own local development machine and trusted code.
Do NOT expose this local runner to the public internet or deploy it as a
multi-user public service. Arbitrary code execution on a web server is dangerous.

For an online public deployment:
1. Set APP_ENV=production.
2. Do not set RUNNER_MODE=local. The default is Judge0 mode.
3. Standard Judge0 submissions work, with stdin supplied before execution.
4. Judge0's standard submission API does NOT support live interactive stdin.
5. To offer live terminal input online, deploy a separate streaming execution
   service that runs each user's program in an isolated sandbox (for example,
   per-job microVM/container with strict CPU, memory, filesystem, process,
   network and time limits). Connect that service to the Flask Socket.IO
   events. Do not implement this by running untrusted programs directly in
   the Flask web process.

LOCAL WINDOWS SETUP
-------------------
1. Back up your current Easy_Compiler folder.
2. Extract this package into your project, keeping this structure:

   Easy_Compiler/
       app.py
       requirements.txt
       .env.example
       frontend/
           index.html
           style.css
           script.js

3. Open PowerShell in the Easy_Compiler folder.
4. Create and activate a virtual environment:

   py -3 -m venv .venv
   .\.venv\Scripts\Activate.ps1

5. Install packages:

   python -m pip install --upgrade pip
   python -m pip install -r requirements.txt

6. Start the application:

   python app.py

7. Open:

   http://127.0.0.1:5000

LOCAL LANGUAGE REQUIREMENTS
---------------------------
Python: current Python interpreter (uses sys.executable).
JavaScript: Node.js (node on PATH).
C: GCC (gcc on PATH).
C++: G++ (g++ on PATH).
Java: JDK with javac and java on PATH; source must define public class Main.
Go: Go toolchain (go on PATH).
PHP: PHP CLI (php on PATH).
Ruby: Ruby CLI (ruby on PATH).
Rust: rustc on PATH.
TypeScript: TypeScript compiler (tsc) and Node.js on PATH.
C#: Local interactive mode is not configured in this starter; use Judge0
for non-interactive C# submissions until a .NET runner is added.

AI ERROR EXPLANATIONS
---------------------
Rule-based explanations work without an API key.
To enable the AI fallback, set environment variables before starting Flask:

   $env:AI_API_KEY="your-secret-key"
   $env:AI_BASE_URL="https://api.openai.com/v1"
   $env:AI_MODEL="gpt-4o-mini"

Keep the API key on the backend. Never put it in script.js or HTML.
AI output is a suggestion for learning, not a guaranteed correction.

CURRENT IMPLEMENTATION NOTES
----------------------------
- Local runner accepts terminal input through Socket.IO.
- A run is limited to 10 seconds and output is capped.
- These controls are basic safeguards, not a complete security sandbox.
- Do not use local mode for code submitted by strangers or public users.
- Judge0 API endpoint is used for non-interactive execution only.
- Online live interactive execution is an integration task requiring a
  separate isolated streaming runner and its protocol/credentials.
- This starter does not claim online live input is already implemented.
