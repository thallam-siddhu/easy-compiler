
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
    code: 'name = input("Enter your name: ")\nprint("Hello", name)\nage = input("Enter your age: ")\nprint("Your age is", age)'
  },

  c: {
    name: "C",
    extension: "main.c",
    monaco: "c",
    code: '#include <stdio.h>\nint main(void) {\n    char name[100];\n    printf("Enter your name: ");\n    fflush(stdout);\n    scanf("%99s", name);\n    printf("Hello, %s\\n", name);\n    return 0;\n}'
  },

  cpp: {
    name: "C++",
    extension: "main.cpp",
    monaco: "cpp",
    code: '#include <iostream>\n#include <string>\nusing namespace std;\nint main() {\n    string name;\n    cout << "Enter your name: " << flush;\n    getline(cin, name);\n    cout << "Hello, " << name << endl;\n    return 0;\n}'
  },

  java: {
    name: "Java",
    extension: "Main.java",
    monaco: "java",
    code: 'import java.util.Scanner;\npublic class Main {\n    public static void main(String[] args) {\n        Scanner sc = new Scanner(System.in);\n        System.out.print("Enter your name: ");\n        System.out.flush();\n        String name = sc.nextLine();\n        System.out.println("Hello " + name);\n    }\n}'
  },

  javascript: {
    name: "JavaScript",
    extension: "main.js",
    monaco: "javascript",
    code: 'const readline = require("readline");\nconst rl = readline.createInterface({ input: process.stdin, output: process.stdout });\nrl.question("Enter your name: ", name => {\n  console.log("Hello " + name);\n  rl.close();\n});'
  },

  csharp: {
    name: "C#",
    extension: "Program.cs",
    monaco: "csharp",
    code: 'using System;\nclass Program {\n    static void Main() {\n        Console.Write("Enter your name: ");\n        string name = Console.ReadLine();\n        Console.WriteLine("Hello " + name);\n    }\n}'
  },

  go: {
    name: "Go",
    extension: "main.go",
    monaco: "go",
    code: 'package main\nimport "fmt"\nfunc main() {\n    var name string\n    fmt.Print("Enter your name: ")\n    fmt.Scanln(&name)\n    fmt.Println("Hello", name)\n}'
  },

  php: {
    name: "PHP",
    extension: "main.php",
    monaco: "php",
    code: '<?php\necho "Enter your name: ";\n$name = trim(fgets(STDIN));\necho "Hello " . $name . PHP_EOL;\n?>'
  },

  ruby: {
    name: "Ruby",
    extension: "main.rb",
    monaco: "ruby",
    code: 'print "Enter your name: "\nname = gets.chomp\nputs "Hello #{name}"'
  },

  rust: {
    name: "Rust",
    extension: "main.rs",
    monaco: "rust",
    code: 'use std::io::{self, Write};\nfn main() {\n    let mut name = String::new();\n    print!("Enter your name: ");\n    io::stdout().flush().expect("Could not flush output");\n    io::stdin().read_line(&mut name).expect("Failed to read input");\n    println!("Hello {}", name.trim());\n}'
  },

  typescript: {
    name: "TypeScript",
    extension: "main.ts",
    monaco: "typescript",
    code: 'const message: string = "Hello, Easy Compiler!";\nconsole.log(message);'
  }
};

let editor = null;
let editorReady = false;
let currentLanguage = "python";

let socket = null;
let runStartedAt = 0;
let running = false;

let activeTerminalInput = null;

const monacoVersion = "0.52.2";

const monacoCdn =
  `https://cdnjs.cloudflare.com/ajax/libs/monaco-editor/${monacoVersion}/min/vs`;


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


/* =========================================
   INLINE TERMINAL INPUT
========================================= */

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

    if (!running || !socket || activeTerminalInput !== input) {
      return;
    }

    // Read the value typed by the user.
    const value = input.textContent || "";

    // Prevent submitting the same input twice.
    input.contentEditable = "false";

    // Replace the editable element with a normal text node.
    const submittedText = document.createTextNode(value);

    input.replaceWith(submittedText);

    // Add a real HTML line break after the submitted input.
    const lineBreak = document.createElement("br");

    submittedText.after(lineBreak);

    input.classList.add("input-echo");

    // Clear the active input reference.
    activeTerminalInput = null;

    // Send input to the Python/backend process.
    socket.emit("terminal_input", {
      text: value
    });

    scrollTerminal();
  });

  terminalBody.appendChild(input);

  activeTerminalInput = input;

  scrollTerminal();

  // Automatically focus the input cursor.
  input.focus();
}


/* =========================================
   TERMINAL OUTPUT
========================================= */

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

  // Preserve every newline received from the running program.
  output.style.whiteSpace = "pre-wrap";
  output.style.display = "inline";

  output.textContent = text;

  terminalBody.appendChild(output);

  scrollTerminal();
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
   SOCKET CONNECTION
========================================= */

function connectSocket() {
  if (typeof io === "undefined") {
    appendTerminal(
      "Socket.IO library could not load. Check your internet connection.\n",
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

    // Remove an old editable cursor if one exists.
    // Normally there should be none after input submission.
    if (activeTerminalInput) {
      removeInlineInput();
    }

    // Display the actual program output.
    appendTerminal(data.text || "");

    // Put the cursor after the latest program output.
    // This lets the user type beside the next input prompt.
    createInlineInput();
  });


  socket.on("terminal_finished", (data) => {
    setRunning(false);

    executionStatus.textContent =
      data.status || "Execution finished";

    executionTime.textContent =
      `${((performance.now() - runStartedAt) / 1000).toFixed(2)} s`;

    if (data.return_code !== 0) {
      const diagnostic = terminalBody.innerText;

      requestExplanation(diagnostic.slice(-12000));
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
        "\nTerminal connection lost. Run again to reconnect.\n",
        "error"
      );
    }
  });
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
      editor = monaco.editor.create(
        $("codeEditor"),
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

          scrollBeyondLastLine: false,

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
    }
  );
}


/* =========================================
   RUN PROGRAM
========================================= */

function runProgram() {
  if (!editorReady || !editor || !socket) return;

  if (running) return;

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

  executionStatus.textContent = "Starting local program...";

  executionTime.textContent = "";

  setRunning(true);

  appendTerminal(
    `Running ${languages[currentLanguage].name} program...\n`,
    "system"
  );

  socket.emit("terminal_start", {
    language: currentLanguage,
    code: code
  });
}


/* =========================================
   LANGUAGE SELECTION
========================================= */

languageSelect.addEventListener("change", () => {
  const selected = languageSelect.value;

  if (!languages[selected]) return;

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


stopBtn.addEventListener("click", () => {
  if (socket && running) {
    socket.emit("terminal_stop");

    setRunning(false);

    executionStatus.textContent = "Stopping program...";
  }
});


clearBtn.addEventListener("click", clearTerminal);


clearCodeBtn.addEventListener("click", () => {
  if (!editorReady) return;

  editor.setValue("");

  clearTerminal();

  executionStatus.textContent = "Ready to code";

  editor.focus();
});


/* =========================================
   START APPLICATION
========================================= */

initializeEditor();

connectSocket();
