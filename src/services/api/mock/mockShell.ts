/**
 * Mock Shell：一期没有 Rust/Java 后端时，用它在 xterm 里模拟一台可交互的 Linux。
 * 只做演示与验收（ls/cd/pwd/top…），不解析真实文件系统。
 */

export interface ShellHostInfo {
  user: string;
  host: string;
  serverName: string;
}

const FILES: Record<string, string> = {
  "/etc/os-release":
    'PRETTY_NAME="Ubuntu 24.04.1 LTS"\nNAME="Ubuntu"\nVERSION_ID="24.04"\n',
  "/var/log/nginx/error.log":
    "2026/10/28 09:12:44 [error] 812#812: *1932 connect() failed (111: Connection refused) while connecting to upstream, client: 10.10.4.19, server: api.example.com, request: \"GET /v1/orders HTTP/1.1\", upstream: \"http://127.0.0.1:8080/v1/orders\"\n",
  "/etc/nginx/nginx.conf":
    "user www-data;\nworker_processes auto;\ninclude /etc/nginx/modules-enabled/*.conf;\n\nevents {\n    worker_connections 768;\n}\n",
  "/etc/hostname": "sandbox\n",
};

const LS_OUTPUT = [
  "\x1b[34mapp\x1b[0m   \x1b[34mlogs\x1b[0m   \x1b[34mnginx\x1b[0m   deploy.sh   README.md",
  "",
];

export class MockShell {
  private cwd = "~";
  private buffer = "";
  private cursor = 0;
  private history: string[] = [];
  private historyIndex = -1;
  private draftBeforeHistory = "";
  private queue: string[] = [];
  private draining = false;
  private busy = false;
  private closed = false;

  constructor(
    private readonly info: ShellHostInfo,
    private readonly emit: (chunk: string) => void,
    private readonly onBusyChange?: (busy: boolean) => void,
  ) { }

  start(): void {
    this.enqueue(
      [
        `Welcome to superShell 0.1.0 (mock session)`,
        `  ${this.info.serverName} · 演示环境，命令输出为本地模拟`,
        `  输入 \x1b[36mhelp\x1b[0m 查看可用命令`,
        "",
      ].join("\r\n"),
      () => this.prompt(),
    );
  }

  write(data: string): void {
    if (this.closed) return;

    // 控制键优先：Ctrl+C / Ctrl+L / 方向键
    if (data.includes("\x03")) {
      this.interrupt();
      return;
    }
    if (data.includes("\x0c")) {
      this.emit("\x1b[2J\x1b[H");
      this.prompt();
      return;
    }
    if (this.busy) return;

    let index = 0;
    while (index < data.length) {
      const rest = data.slice(index);
      if (rest.startsWith("\x1b[A")) {
        this.recallHistory(-1);
        index += 3;
        continue;
      }
      if (rest.startsWith("\x1b[B")) {
        this.recallHistory(1);
        index += 3;
        continue;
      }
      if (rest.startsWith("\x1b[C")) {
        this.moveCursor(1);
        index += 3;
        continue;
      }
      if (rest.startsWith("\x1b[D")) {
        this.moveCursor(-1);
        index += 3;
        continue;
      }

      const char = data[index];
      index += 1;

      if (char === "\r") {
        this.submit();
      } else if (char === "\x7f") {
        this.backspace();
      } else if (char === "\t") {
        // 一期不支持补全，保持无副作用
      } else if (char >= " " || char === "") {
        this.insert(char);
      }
    }
  }

  dispose(): void {
    this.closed = true;
    this.queue = [];
  }

  /* ---------------- 行编辑 ---------------- */

  private insert(char: string): void {
    if (this.cursor === this.buffer.length) {
      this.buffer += char;
      this.cursor += 1;
      this.emit(char);
      return;
    }
    this.buffer =
      this.buffer.slice(0, this.cursor) + char + this.buffer.slice(this.cursor);
    this.cursor += 1;
    this.redraw();
  }

  private backspace(): void {
    if (this.cursor === 0) return;
    if (this.cursor === this.buffer.length) {
      this.buffer = this.buffer.slice(0, -1);
      this.cursor -= 1;
      this.emit("\b \b");
      return;
    }
    this.buffer =
      this.buffer.slice(0, this.cursor - 1) + this.buffer.slice(this.cursor);
    this.cursor -= 1;
    this.redraw();
  }

  private moveCursor(delta: number): void {
    const next = this.cursor + delta;
    if (next < 0 || next > this.buffer.length) return;
    this.cursor = next;
    this.emit(delta < 0 ? "\x1b[D" : "\x1b[C");
  }

  private redraw(): void {
    this.emit(`\r\x1b[K${this.promptText()}${this.buffer}`);
    const back = this.buffer.length - this.cursor;
    if (back > 0) this.emit(`\x1b[${back}D`);
  }

  private recallHistory(direction: -1 | 1): void {
    if (this.history.length === 0) return;
    if (this.historyIndex === -1) {
      this.draftBeforeHistory = this.buffer;
      this.historyIndex = this.history.length - 1;
    } else if (direction < 0) {
      this.historyIndex = Math.max(0, this.historyIndex - 1);
    } else {
      this.historyIndex += 1;
      if (this.historyIndex >= this.history.length) {
        this.historyIndex = -1;
        this.buffer = this.draftBeforeHistory;
        this.cursor = this.buffer.length;
        this.redraw();
        return;
      }
    }
    this.buffer = this.history[this.historyIndex] ?? "";
    this.cursor = this.buffer.length;
    this.redraw();
  }

  /* ---------------- 命令执行 ---------------- */

  private submit(): void {
    const line = this.buffer.trim();
    this.emit("\r\n");
    if (line) this.history.push(line);
    this.historyIndex = -1;
    this.buffer = "";
    this.cursor = 0;

    if (!line) {
      this.prompt();
      return;
    }

    const [command, ...args] = line.split(/\s+/);
    const output = this.run(command, args);
    if (output === null) return;

    this.setBusy(true);
    this.enqueue(output, () => {
      this.setBusy(false);
      this.prompt();
    });
  }

  private interrupt(): void {
    this.queue = [];
    this.draining = false;
    this.setBusy(false);
    this.emit("^C\r\n");
    this.buffer = "";
    this.cursor = 0;
    this.prompt();
  }

  private run(command: string, args: string[]): string | null {
    switch (command) {
      case "help":
        return [
          "可用命令（演示）：",
          "  ls           列出当前目录",
          "  cd <dir>     切换目录（~ / .. / /var/log）",
          "  pwd          显示当前路径",
          "  cat <file>   查看示例文件",
          "  whoami       当前用户",
          "  uname -a     内核信息",
          "  df -h        磁盘占用",
          "  top          进程快照",
          "  systemctl status <svc>  服务状态",
          "  ss -lntp     端口监听",
          "  history      历史命令",
          "  echo / date / clear / exit",
          "",
        ].join("\r\n");

      case "ls":
        return LS_OUTPUT.join("\r\n");

      case "pwd":
        return `${this.resolvePath(".")}\r\n`;

      case "cd": {
        const target = args[0] ?? "~";
        if (target === "~" || target === "/") {
          this.cwd = target === "~" ? "~" : "/";
          return "";
        }
        if (target === "..") {
          this.cwd = this.cwd === "~" || this.cwd === "/" ? this.cwd : "~";
          return "";
        }
        if (["app", "logs", "nginx", "/var/log", "log"].includes(target)) {
          this.cwd = target.startsWith("/") ? target : `~/${target}`;
          return "";
        }
        return `bash: cd: ${target}: No such file or directory\r\n`;
      }

      case "whoami":
        return `${this.info.user}\r\n`;

      case "uname":
        return `Linux ${this.info.host} 6.8.0-45-generic #45-Ubuntu SMP PREEMPT_DYNAMIC x86_64 GNU/Linux\r\n`;

      case "date":
        return `${new Date().toString()}\r\n`;

      case "echo":
        return `${args.join(" ")}\r\n`;

      case "history":
        return (
          this.history.map((item, i) => `  ${i + 1}  ${item}`).join("\r\n") +
          "\r\n"
        );

      case "cat": {
        const path = args[0] ?? "";
        const content = FILES[path];
        if (!content) return `cat: ${path}: No such file or directory\r\n`;
        return content.replace(/\n/g, "\r\n");
      }

      case "df":
        return [
          "Filesystem      Size  Used Avail Use% Mounted on",
          "/dev/nvme0n1p2   98G   71G   22G  77% /",
          "/dev/nvme0n1p1  512M  6.1M  506M   2% /boot/efi",
          "tmpfs           3.9G   12M  3.9G   1% /run",
          "",
        ].join("\r\n");

      case "top":
        return [
          "top - 09:32:11 up 42 days,  3:12,  1 user,  load average: 0.42, 0.55, 0.61",
          "Tasks: 128 total,   1 running, 127 sleeping,   0 stopped,   0 zombie",
          "%Cpu(s):  6.3 us,  1.2 sy,  0.0 ni, 92.1 id,  0.4 wa",
          "MiB Mem :   3924.0 total,    412.6 free,   1810.3 used,   1701.1 buff/cache",
          "",
          "  PID USER      PR  NI    VIRT    RES  %CPU  %MEM     TIME+ COMMAND",
          "  812 www-data  20   0  742120  68204   4.3   1.7  18:22.31 nginx",
          " 1044 app       20   0 2841200 412880   2.1  10.3  92:04.11 java",
          "  621 root      20   0  102400   9216   0.3   0.2   4:12.08 sshd",
          "",
        ].join("\r\n");

      case "ss":
        return [
          "State  Recv-Q Send-Q Local Address:Port  Peer Address:Port Process",
          "LISTEN 0      511          0.0.0.0:80         0.0.0.0:*     users:((\"nginx\",pid=812,fd=6))",
          "LISTEN 0      511          0.0.0.0:443        0.0.0.0:*     users:((\"nginx\",pid=812,fd=7))",
          "LISTEN 0      128          0.0.0.0:22         0.0.0.0:*     users:((\"sshd\",pid=621,fd=3))",
          "",
        ].join("\r\n");

      case "systemctl": {
        const service = args[1] ?? "app-api";
        return [
          `● ${service}.service - ${service}`,
          `     Loaded: loaded (/etc/systemd/system/${service}.service; enabled)`,
          `     Active: \x1b[31mactivating (auto-restart)\x1b[0m since Wed 2026-10-28 09:12:40 CST; 18s ago`,
          `    Process: 1902 ExecStart=/opt/app/start.sh (code=exited, status=1/FAILURE)`,
          `   Main PID: 1902 (code=exited, status=1/FAILURE)`,
          "",
          "Oct 28 09:12:40 prod-web-01 start.sh[1902]: BindException: Address already in use: 8080",
          "",
        ].join("\r\n");
      }

      case "clear":
        this.emit("\x1b[2J\x1b[H");
        this.prompt();
        return null;

      case "exit":
        this.emit("logout\r\n");
        this.closed = true;
        return null;

      default:
        return `bash: ${command}: command not found\r\n`;
    }
  }

  private resolvePath(target: string): string {
    if (target === ".") {
      return this.cwd === "~" ? `/home/${this.info.user}` : this.cwd;
    }
    return target;
  }

  /* ---------------- 输出泵 ---------------- */

  private enqueue(text: string, after?: () => void): void {
    const chunkSize = 28;
    for (let i = 0; i < text.length; i += chunkSize) {
      this.queue.push(text.slice(i, i + chunkSize));
    }
    if (after) this.pendingAfterDrain = after;
    this.drain();
  }

  private pendingAfterDrain: (() => void) | null = null;

  private drain(): void {
    if (this.draining) return;
    this.draining = true;
    const step = () => {
      const chunk = this.queue.shift();
      if (chunk === undefined) {
        this.draining = false;
        const after = this.pendingAfterDrain;
        this.pendingAfterDrain = null;
        after?.();
        return;
      }
      this.emit(chunk);
      window.setTimeout(step, 12);
    };
    step();
  }

  private setBusy(busy: boolean): void {
    if (this.busy === busy) return;
    this.busy = busy;
    this.onBusyChange?.(busy);
  }

  private promptText(): string {
    const path = this.cwd === "~" ? "~" : this.cwd;
    return `\x1b[32m${this.info.user}@${this.info.host}\x1b[0m:\x1b[34m${path}\x1b[0m$ `;
  }

  private prompt(): void {
    if (this.closed) return;
    this.emit(this.promptText());
  }
}
