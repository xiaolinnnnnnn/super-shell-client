/** 快捷命令（命令片段）：结构与 electerm `store/quick-command.js` 对齐的前端子集 */
export interface QuickCommand {
  id: string;
  name: string;
  /** 多行命令：按行依次发送并回车 */
  command: string;
  labels: string[];
  /** 使用次数，用于"最近使用"排序 */
  clickCount: number;
  /** 发送到当前分组的全部终端 */
  runInAll?: boolean;
}

export const QUICK_COMMAND_SEEDS: QuickCommand[] = [
  {
    id: "qc-sysinfo",
    name: "系统概况",
    command: "uname -a\ndf -h\nfree -h",
    labels: ["系统"],
    clickCount: 0,
  },
  {
    id: "qc-disk",
    name: "磁盘占用 Top 10",
    command: "du -sh /* 2>/dev/null | sort -rh | head -10",
    labels: ["磁盘"],
    clickCount: 0,
  },
  {
    id: "qc-docker",
    name: "Docker 容器状态",
    command: "docker ps --format 'table {{.Names}}\\t{{.Status}}\\t{{.Ports}}'",
    labels: ["Docker"],
    clickCount: 0,
  },
  {
    id: "qc-ports",
    name: "端口监听",
    command: "ss -tulnp | head -30",
    labels: ["网络"],
    clickCount: 0,
  },
  {
    id: "qc-nginx",
    name: "Nginx 错误日志",
    command: "tail -n 100 /var/log/nginx/error.log",
    labels: ["日志"],
    clickCount: 0,
  },
  {
    id: "qc-last",
    name: "最近登录记录",
    command: "last -n 10",
    labels: ["安全"],
    clickCount: 0,
  },
];
