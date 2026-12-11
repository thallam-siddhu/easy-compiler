
const $ = (id) => document.getElementById(id);

const languageSelect = $("language");
const runBtn = $("runBtn");
const stopBtn = $("stopBtn");
const clearBtn = $("clearBtn");
const clearCodeBtn = $("clearCodeBtn");

const terminalBody = $("terminalBody");

const fileName = $("fileName");
const editorLanguage = $("editorLanguage");

const executionStatus = $("executionStatus");
const executionTime = $("executionTime");
const cursorPosition = $("cursorPosition");

const languages = {
  python: {
    name: "Python",
    extension: "main.py",
    monaco: "python",
    jdoodle: "python3",
    versionIndex: 6,
    code: 'name = input("Enter your name: ")\nprint("Hello", name)\nage = input("Enter your age: ")\nprint("Your age is", age)'
  },

  c: {
    name: "C",
    extension: "main.c",
    monaco: "c",
    jdoodle: "c",
    versionIndex: 7,
    code: '#include <stdio.h>\nint main(void) {\n    char name[100];\n    printf("Enter your name: ");\n    fflush(stdout);\n    scanf("%99s", name);\n    printf("Hello, %s\\n", name);\n    return 0;\n}'
  },

  cpp: {
    name: "C++",
    extension: "main.cpp",
    monaco: "cpp",
    jdoodle: "cpp",
    versionIndex: 7,
    code: '#include <iostream>\n#include <string>\nusing namespace std;\nint main() {\n    string name;\n    cout << "Enter your name: " << flush;\n    getline(cin, name);\n    cout << "Hello, " << name << endl;\n    return 0;\n}'
  },

  java: {
    name: "Java",
    extension: "Main.java",
    monaco: "java",
    jdoodle: "java",
    versionIndex: 6,
    code: 'import java.util.Scanner;\npublic class Main {\n    public static void main(String[] args) {\n        Scanner sc = new Scanner(System.in);\n        System.out.print("Enter your name: ");\n        System.out.flush();\n        String name = sc.nextLine();\n        System.out.println("Hello " + name);\n    }\n}'
  },

  javascript: {
    name: "JavaScript",
    extension: "main.js",
    monaco: "javascript",
    jdoodle: "nodejs",
    versionIndex: 7,
    code: 'const readline = require("readline");\nconst rl = readline.createInterface({ input: process.stdin, output: process.stdout });\nrl.question("Enter your name: ", name => {\n  console.log("Hello " + name);\n  rl.close();\n});'
  },

  csharp: {
    name: "C#",
    extension: "Program.cs",
    monaco: "csharp",
    jdoodle: "csharp",
    versionIndex: 6,
    code: 'using System;\nclass Program {\n    static void Main() {\n        Console.Write("Enter your name: ");\n        string name = Console.ReadLine();\n        Console.WriteLine("Hello " + name);\n    }\n}'
  },

  go: {
    name: "Go",
    extension: "main.go",
    monaco: "go",
    jdoodle: "go",
    versionIndex: 6,
    code: 'package main\nimport "fmt"\nfunc main() {\n    var name string\n    fmt.Print("Enter your name: ")\n    fmt.Scanln(&name)\n    fmt.Println("Hello", name)\n}'
  },

  php: {
    name: "PHP",
    extension: "main.php",
    monaco: "php",
    jdoodle: "php",
    versionIndex: 6,
    code: '<?php\necho "Enter your name: ";\n$name = trim(fgets(STDIN));\necho "Hello " . $name . PHP_EOL;\n?>'
  },

  ruby: {
    name: "Ruby",
    extension: "main.rb",
    monaco: "ruby",
    jdoodle: "ruby",
    versionIndex: 6,
    code: 'print "Enter your name: "\nname = gets.chomp\nputs "Hello #{name}"'
  },

  rust: {
    name: "Rust",
    extension: "main.rs",
    monaco: "rust",
    jdoodle: "rust",
    versionIndex: 6,
    code: 'use std::io::{self, Write};\nfn main() {\n    let mut name = String::new();\n    print!("Enter your name: ");\n    io::stdout().flush().expect("Could not flush output");\n    io::stdin().read_line(&mut name).expect("Failed to read input");\n    println!("Hello {}", name.trim());\n}'
  },

  typescript: {
    name: "TypeScript",
    extension: "main.ts",
    monaco: "typescript",
    jdoodle: "typescript",
    versionIndex: 1,
    code: 'const message: string = "Hello, Easy Compiler!";\nconsole.log(message);'
  }
};

let editor = null;
let editorReady = false;
let currentLanguage = "python";

let socket = null;
let jdoodleClient = null;
let jdoodleConnected = false;
let jdoodleToken = null;
let jdoodleTokenTime = 0;

let executionMode = null;

let runStartedAt = 0;
let running = false;
let activeTerminalInput = null;

const monacoVersion = "0.52.2";

const monacoCdn =
  `https://cdnjs.cloudflare.com/ajax/libs/monaco-editor/${monacoVersion}/min/vs`;

const JDOODLE_SOCKET_URL =
  "https://api.jdoodle.com/v1/stomp";

const JDOODLE_SEND_URL =
  "/app/execute-ws-api-token";

const JDOODLE_QUEUE =
  "/user/queue/execute-i";


/* =========================================
   TERMINAL HELPERS
========================================= */

function scrollTerminal() {
  terminalBody.scrollTop = terminalBody.scrollHeight;
}

function removeInlineInput() {
  if (activeTerminalInput) {
    activeTerminalInput.remove();
    activeTerminalInput = null;
  }
}

function appendTerminal(text, cls = "") {
  if (text === undefined || text === null || text === "") {
    return;
  }

  const welcome = terminalBody.querySelector(".terminal-welcome");

  if (welcome) {
    welcome.remove();
  }

  const output = document.createElement("span");

  output.className = `terminal-line ${cls}`;
  output.style.whiteSpace = "pre-wrap";
  output.style.display = "inline";
  output.textContent = text;

  terminalBody.appendChild(output);

  scrollTerminal();
}


/* =========================================
   INLINE TERMINAL INPUT
========================================= */

function sendProgramInput(value) {
  if (!running) return;

  if (executionMode === "local") {
    if (!socket || !socket.connected) {
      appendTerminal("\nLocal terminal connection lost.\n", "error");
      return;
    }

    socket.emit("terminal_input", {
      text: value
    });

    return;
  }

  if (executionMode === "jdoodle") {
    if (!jdoodleClient || !jdoodleConnected) {
      appendTerminal("\nJDoodle connection is unavailable.\n", "error");
      return;
    }

    try {
      jdoodleClient.send(
        JDOODLE_SEND_URL,
        value + "\n",
        {
          message_type: "input",
          token: jdoodleToken
        }
      );
    } catch (error) {
      appendTerminal("\nUnable to send program input.\n", "error");
    }
  }
}

function createInlineInput() {
  if (!running || activeTerminalInput) return;

  const input = document.createElement("span");

  input.className = "terminal-inline-input";
  input.contentEditable = "true";
  input.spellcheck = false;

  input.setAttribute("role", "textbox");
  input.setAttribute("aria-label", "Program input");

  input.style.cssText = `
    display: inline;
    min-width: 8px;
    outline: none;
    color: #f8fafc;
    caret-color: #60a5fa;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    cursor: text;
  `;

  input.addEventListener("keydown", (event) => {
    if (event.key !== "Enter") return;

    event.preventDefault();

    if (!running || activeTerminalInput !== input) {
      return;
    }

    const value = input.textContent || "";

    input.contentEditable = "false";

    const submittedText = document.createTextNode(value);
    input.replaceWith(submittedText);

    const lineBreak = document.createElement("br");
    submittedText.after(lineBreak);

    input.classList.add("input-echo");

    activeTerminalInput = null;

    sendProgramInput(value);

    scrollTerminal();
  });

  terminalBody.appendChild(input);

  activeTerminalInput = input;

  scrollTerminal();

  input.focus();
}


/* =========================================
   CLEAR TERMINAL
========================================= */

function clearTerminal() {
  removeInlineInput();

  terminalBody.replaceChildren();

  const welcome = document.createElement("div");

  welcome.className = "terminal-welcome";
  welcome.textContent =
    "Terminal cleared. Click Run Code to execute your program.";

  terminalBody.appendChild(welcome);

  $("explanationPanel").hidden = true;

  executionStatus.textContent = "Terminal cleared";
  executionTime.textContent = "";
}


/* =========================================
   RUNNING STATUS
========================================= */

function setRunning(value) {
  running = value;

  runBtn.disabled = value;
  stopBtn.disabled = !value;

  runBtn.innerHTML = value
    ? "⏳ Running..."
    : "<span>▶</span> Run Code";

  if (!value) {
    removeInlineInput();
  }
}


/* =========================================
   EDITOR INFORMATION
========================================= */

function updateEditorInformation() {
  if (!editorReady) return;

  const cfg = languages[currentLanguage];

  fileName.textContent = cfg.extension;
  editorLanguage.textContent = cfg.name;

  monaco.editor.setModelLanguage(
    editor.getModel(),
    cfg.monaco
  );
}


/* =========================================
   ERROR EXPLANATION
========================================= */

function showExplanation(data) {
  $("explanationPanel").hidden = false;

  $("errorTitle").textContent =
    data.title || "Program error";

  $("errorWhat").textContent =
    data.what_happened || "";

  $("errorFix").textContent =
    data.how_to_fix || "";

  $("errorTip").textContent =
    data.beginner_tip || "";

  $("explanationSource").textContent =
    data.source === "ai"
      ? "AI EXPLANATION"
      : "BASIC EXPLANATION";

  const example = data.corrected_example || "";

  $("correctedExampleWrap").hidden = !example;
  $("correctedExample").textContent = example;
}

async function requestExplanation(diagnostic) {
  if (!diagnostic) return;

  try {
    const response = await fetch("/api/explain", {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        language: currentLanguage,
        code: editor.getValue(),
        diagnostic: diagnostic
      })
    });

    if (response.ok) {
      showExplanation(await response.json());
    }

  } catch (err) {
    appendTerminal(
      "\nCould not load the error explanation.\n",
      "error"
    );
  }
}


/* =========================================
   LOAD EXECUTION MODE
========================================= */

async function loadExecutionMode() {
  try {
    const response = await fetch("/api/health");

    if (!response.ok) {
      throw new Error("Health check failed.");
    }

    const data = await response.json();

    executionMode = data.interactive_local_enabled
      ? "local"
      : "jdoodle";

    if (executionMode === "local") {
      $("terminalMode").textContent = "LOCAL INTERACTIVE";
      connectSocket();
    } else {
      $("terminalMode").textContent = "JDOODLE INTERACTIVE";
    }

    executionStatus.textContent = "Ready to execute";

  } catch (error) {
    executionStatus.textContent = "Server connection unavailable";

    appendTerminal(
      "\nUnable to detect the execution server. Refresh the page and try again.\n",
      "error"
    );
  }
}


/* =========================================
   LOCAL SOCKET CONNECTION
========================================= */

function connectSocket() {
  if (typeof io === "undefined") {
    appendTerminal(
      "Socket.IO library could not load.\n",
      "error"
    );

    return;
  }

  socket = io();

  socket.on("connect", () => {
    $("terminalMode").textContent = "LOCAL INTERACTIVE";
  });

  socket.on("terminal_started", (data) => {
    executionStatus.textContent =
      data.message || "Program running";

    setRunning(true);
  });

  socket.on("terminal_output", (data) => {
    if (!running) return;

    if (activeTerminalInput) {
      removeInlineInput();
    }

    appendTerminal(data.text || "");

    createInlineInput();
  });

  socket.on("terminal_finished", (data) => {
    setRunning(false);

    executionStatus.textContent =
      data.status || "Execution finished";

    executionTime.textContent =
      `${((performance.now() - runStartedAt) / 1000).toFixed(2)} s`;

    if (data.return_code !== 0) {
      requestExplanation(
        terminalBody.innerText.slice(-12000)
      );
    }
  });

  socket.on("terminal_error", (data) => {
    setRunning(false);

    executionStatus.textContent = "Execution failed";

    appendTerminal(
      `\n${data.message || "Unknown execution error"}\n`,
      "error"
    );

    requestExplanation(
      data.diagnostic || data.message || ""
    );
  });

  socket.on("disconnect", () => {
    if (running) {
      setRunning(false);

      executionStatus.textContent = "Connection lost";

      appendTerminal(
        "\nLocal terminal connection lost. Run again to reconnect.\n",
        "error"
      );
    }
  });
}


/* =========================================
   JDOODLE TOKEN
========================================= */

async function getJDoodleToken() {
  const tokenAge = Date.now() - jdoodleTokenTime;

  if (
    jdoodleToken &&
    tokenAge < 165000
  ) {
    return jdoodleToken;
  }

  const response = await fetch("/api/jdoodle/token", {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify({})
  });

  const data = await response.json();

  if (!response.ok || !data.token) {
    throw new Error(
      data.error || "Unable to obtain JDoodle access token."
    );
  }

  jdoodleToken = data.token;
  jdoodleTokenTime = Date.now();

  return jdoodleToken;
}


/* =========================================
   JDOODLE CONNECTION
========================================= */

function disconnectJDoodle() {
  if (jdoodleClient) {
    try {
      jdoodleClient.disconnect(() => {});
    } catch (error) {
      // Ignore disconnect errors.
    }
  }

  jdoodleClient = null;
  jdoodleConnected = false;
}

async function connectJDoodle(token) {
  if (
    jdoodleClient &&
    jdoodleConnected
  ) {
    return jdoodleClient;
  }

  if (
    typeof SockJS === "undefined" ||
    typeof webstomp === "undefined"
  ) {
    throw new Error(
      "JDoodle browser libraries failed to load. Refresh the page."
    );
  }

  disconnectJDoodle();

  return new Promise((resolve, reject) => {
    const client = webstomp.over(
      new SockJS(JDOODLE_SOCKET_URL),
      {
        heartbeat: false
      }
    );

    jdoodleClient = client;

    client.connect(
      {},
      () => {
        jdoodleConnected = true;

        client.subscribe(
          JDOODLE_QUEUE,
          handleJDoodleMessage
        );

        resolve(client);
      },
      () => {
        jdoodleConnected = false;

        reject(
          new Error(
            "Could not connect to JDoodle. Check your connection and try again."
          )
        );
      }
    );
  });
}


/* =========================================
   JDOODLE MESSAGE HANDLER
========================================= */

function handleJDoodleMessage(message) {
  const status = Number(message.headers.statusCode);
  const body = message.body || "";

  if (status === 201) {
    executionStatus.textContent = "Program running";
    return;
  }

  if (status === 204) {
    executionTime.textContent = body
      ? body
      : `${((performance.now() - runStartedAt) / 1000).toFixed(2)} s`;

    return;
  }

  if (status === 410) {
    setRunning(false);

    executionStatus.textContent = "Execution finished";

    if (!executionTime.textContent) {
      executionTime.textContent =
        `${((performance.now() - runStartedAt) / 1000).toFixed(2)} s`;
    }

    return;
  }

  if ([400, 401, 404, 429, 500].includes(status)) {
    setRunning(false);

    executionStatus.textContent = "JDoodle execution error";

    const messages = {
      400: "JDoodle rejected the execution request.",
      401: "JDoodle authentication failed. Please check the API credentials.",
      404: "JDoodle could not find the requested project.",
      429: "JDoodle daily API allowance has been reached.",
      500: "JDoodle encountered a server error."
    };

    appendTerminal(
      `\n${messages[status] || "JDoodle error"}\n${body}\n`,
      "error"
    );

    return;
  }

  if (body) {
    if (activeTerminalInput) {
      removeInlineInput();
    }

    appendTerminal(body);

    if (running) {
      createInlineInput();
    }
  }
}


/* =========================================
   RUN ON JDOODLE
========================================= */

async function runOnJDoodle(code) {
  const cfg = languages[currentLanguage];

  if (!cfg) {
    throw new Error("Unsupported programming language.");
  }

  const token = await getJDoodleToken();

  if (!running) return;

  const client = await connectJDoodle(token);

  if (!running) {
    disconnectJDoodle();
    return;
  }

  const payload = {
    script: code,
    language: cfg.jdoodle,
    versionIndex: cfg.versionIndex
  };

  client.send(
    JDOODLE_SEND_URL,
    JSON.stringify(payload),
    {
      message_type: "execute",
      token: token
    }
  );

  executionStatus.textContent = "Program submitted to JDoodle";
}


/* =========================================
   MONACO EDITOR INITIALIZATION
========================================= */

function initializeEditor() {
  if (typeof require === "undefined") {
    appendTerminal(
      "Unable to load Monaco Editor. Check your internet connection.\n",
      "error"
    );

    executionStatus.textContent = "Editor unavailable";
    return;
  }

  require.config({
    paths: {
      vs: monacoCdn
    }
  });

  require(
    ["vs/editor/editor.main"],
    () => {
      const editorContainer = $("codeEditor");

      editor = monaco.editor.create(
        editorContainer,
        {
          value: languages.python.code,
          language: "python",
          theme: "vs-dark",

          automaticLayout: true,

          fontSize: 14,
          fontFamily: "Consolas, monospace",

          minimap: {
            enabled: true
          },

          lineNumbers: "on",
          roundedSelection: false,

          // Improved scrolling
          scrollBeyondLastLine: true,
          scrollBeyondLastColumn: 5,
          mouseWheelScrollSensitivity: 1,
          fastScrollSensitivity: 5,
          smoothScrolling: true,
          scrollbar: {
            vertical: "auto",
            horizontal: "auto",
            verticalScrollbarSize: 12,
            horizontalScrollbarSize: 12,
            alwaysConsumeMouseWheel: false
          },

          tabSize: 4,
          insertSpaces: true,
          wordWrap: "on",
          autoIndent: "full",
          formatOnPaste: true,
          suggestOnTriggerCharacters: true,
          quickSuggestions: true,

          padding: {
            top: 15,
            bottom: 15
          }
        }
      );

      editorReady = true;

      editor.onDidChangeCursorPosition(() => {
        const p = editor.getPosition();

        cursorPosition.textContent =
          `Ln ${p.lineNumber}, Col ${p.column}`;
      });

      editor.addCommand(
        monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter,
        runProgram
      );

      executionStatus.textContent = "Ready to execute";

      updateEditorInformation();

      // Recalculate editor layout when the window changes.
      window.addEventListener("resize", () => {
        if (editor) {
          editor.layout();
        }
      });
    }
  );
}


/* =========================================
   RUN PROGRAM
========================================= */

async function runProgram() {
  if (!editorReady || !editor) return;

  if (!executionMode) {
    appendTerminal(
      "Execution server is still connecting. Please try again.\n",
      "error"
    );
    return;
  }

  if (running) return;

  if (
    executionMode === "local" &&
    (!socket || !socket.connected)
  ) {
    appendTerminal(
      "Local terminal is not connected. Refresh the page and try again.\n",
      "error"
    );
    return;
  }

  const code = editor.getValue();

  if (!code.trim()) {
    appendTerminal(
      "Please write some code first.\n",
      "error"
    );

    executionStatus.textContent = "No code";
    return;
  }

  clearTerminal();

  $("explanationPanel").hidden = true;

  runStartedAt = performance.now();

  executionTime.textContent = "";

  setRunning(true);

  appendTerminal(
    `Running ${languages[currentLanguage].name} program...\n`,
    "system"
  );

  try {
    if (executionMode === "local") {
      executionStatus.textContent = "Starting local program...";

      socket.emit("terminal_start", {
        language: currentLanguage,
        code: code
      });

    } else {
      executionStatus.textContent = "Connecting to JDoodle...";

      await runOnJDoodle(code);
    }

  } catch (error) {
    setRunning(false);

    executionStatus.textContent = "Execution failed";

    appendTerminal(
      `\n${error.message || "Unable to start execution."}\n`,
      "error"
    );
  }
}


/* =========================================
   STOP PROGRAM
========================================= */

function stopProgram() {
  if (!running) return;

  if (executionMode === "local") {
    if (socket) {
      socket.emit("terminal_stop");
    }

    setRunning(false);

    executionStatus.textContent = "Stopped by user";
    return;
  }

  if (executionMode === "jdoodle") {
    disconnectJDoodle();

    setRunning(false);

    executionStatus.textContent = "JDoodle connection disconnected";

    appendTerminal(
      "\nTerminal disconnected. The remote execution may continue until JDoodle stops it.\n",
      "system"
    );
  }
}


/* =========================================
   LANGUAGE SELECTION
========================================= */

languageSelect.addEventListener("change", () => {
  const selected = languageSelect.value;

  if (!languages[selected]) return;

  if (running) {
    appendTerminal(
      "\nStop the current program before changing languages.\n",
      "error"
    );

    languageSelect.value = currentLanguage;
    return;
  }

  currentLanguage = selected;

  if (editorReady) {
    editor.setValue(languages[selected].code);
  }

  updateEditorInformation();

  clearTerminal();

  executionStatus.textContent =
    `${languages[selected].name} editor is ready`;
});


/* =========================================
   BUTTON EVENTS
========================================= */

runBtn.addEventListener("click", runProgram);

stopBtn.addEventListener("click", stopProgram);

clearBtn.addEventListener("click", clearTerminal);

clearCodeBtn.addEventListener("click", () => {
  if (!editorReady) return;

  if (running) {
    appendTerminal(
      "\nStop the current program before clearing the code.\n",
      "error"
    );
    return;
  }

  editor.setValue("");

  clearTerminal();

  executionStatus.textContent = "Ready to code";

  editor.focus();
});


/* =========================================
   START APPLICATION
========================================= */

initializeEditor();

loadExecutionMode();
