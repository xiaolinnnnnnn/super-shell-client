import type { CSSProperties, SVGProps } from "react";
import {
  ArrowDown,
  ArrowUp,
  Bot,
  Bug,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  CircleAlert,
  CircleCheck,
  CircleHelp,
  CircleSlash,
  CloudUpload,
  Code,
  Copy,
  Cpu,
  Ellipsis,
  Eraser,
  Eye,
  EyeOff,
  FileKey,
  FileText,
  Globe,
  History,
  Info,
  KeyRound,
  LayoutGrid,
  Link,
  List,
  ListCollapse,
  LoaderCircle,
  Lock,
  LockOpen,
  LogOut,
  MessageSquare,
  Mic,
  Monitor,
  Palette,
  PanelLeft,
  PanelLeftClose,
  PanelRight,
  PanelTop,
  Pencil,
  Pin,
  Play,
  Plug,
  Plus,
  RefreshCw,
  RotateCw,
  Search,
  Server,
  ServerCog,
  Settings,
  Shield,
  Sparkles,
  Square,
  SquareSplitHorizontal,
  SquareSplitVertical,
  SunMoon,
  Terminal,
  Trash2,
  TriangleAlert,
  User,
  Wrench,
  X,
  XCircle,
  Zap,
  ZoomIn,
  ZoomOut,
  type LucideIcon,
} from "lucide-react";
import { cn } from "../../utils/cn";

/**
 * 语义图标名 → lucide 图形。
 *
 * <p>名字沿用工程里既有的语义（`terminal` / `server` / `sparkle` …），
 * 业务代码只认名字、不认具体图标库；换库时只改这一张表。
 * 统一 1.75 描边（lucide 默认 2 偏粗，Apple 语汇更接近 1.5–1.8）。
 */
const ICON_MAP: Record<string, LucideIcon> = {
  add: Plus,
  "arrow-down": ArrowDown,
  "arrow-up": ArrowUp,
  check: Check,
  "chevron-down": ChevronDown,
  "cloud-upload": CloudUpload,
  "chevron-right": ChevronRight,
  chip: Cpu,
  "circle-slash": CircleSlash,
  "clear-all": Eraser,
  clippy: Bot,
  close: X,
  "close-all": XCircle,
  code: Code,
  "color-mode": SunMoon,
  "comment-discussion": MessageSquare,
  copy: Copy,
  "debug-restart": RotateCw,
  "debug-stop": Square,
  edit: Pencil,
  ellipsis: Ellipsis,
  error: CircleAlert,
  eye: Eye,
  "eye-off": EyeOff,
  files: FileText,
  fold: ListCollapse,
  gear: Settings,
  history: History,
  info: Info,
  key: KeyRound,
  "file-key": FileKey,
  layout: LayoutGrid,
  "layout-sidebar-left": PanelLeft,
  "layout-sidebar-left-off": PanelLeftClose,
  "layout-sidebar-right": PanelRight,
  "layout-sidebar-top": PanelTop,
  link: Link,
  "list-unordered": List,
  lock: Lock,
  logout: LogOut,
  loading: LoaderCircle,
  mic: Mic,
  organization: Bot,
  output: FileText,
  pass: CircleCheck,
  "pass-filled": CircleCheck,
  pin: Pin,
  play: Play,
  plug: Plug,
  question: CircleHelp,
  refresh: RefreshCw,
  remote: Globe,
  "screen-normal": Monitor,
  search: Search,
  send: ArrowUp,
  server: Server,
  "server-process": ServerCog,
  "settings-gear": Settings,
  shield: Shield,
  sparkle: Sparkles,
  "split-horizontal": SquareSplitHorizontal,
  "split-vertical": SquareSplitVertical,
  "symbol-color": Palette,
  terminal: Terminal,
  tools: Wrench,
  trash: Trash2,
  bug: Bug,
  user: User,
  unfold: ChevronsUpDown,
  unlock: LockOpen,
  warning: TriangleAlert,
  zap: Zap,
  "zoom-in": ZoomIn,
  "zoom-out": ZoomOut,
};

/** 映射表里没有的兜底：用一个中性图形，避免渲染成空白 */
const FALLBACK_ICON: LucideIcon = ChevronsDownUp;

export interface IconProps
  extends Omit<SVGProps<SVGSVGElement>, "name" | "ref"> {
  /** 语义图标名（见 ICON_MAP），也兼容旧写法里带 `codicon-` 前缀的值 */
  name: string;
  /** 尺寸，默认 1em —— 跟随宿主元素的 font-size，沿用既有字号 token */
  size?: number | string;
  /** 描边粗细，默认 1.75 */
  strokeWidth?: number;
  /** 旋转加载态 */
  spin?: boolean;
}

/**
 * 全工程唯一图标入口。
 *
 * <p>尺寸走 `1em`：组件样式里写 `font-size: 14px` 即可控制图标大小，
 * 和之前字体图标时代的写法保持兼容，避免逐处改尺寸。
 */
export function Icon({
  name,
  size = "1em",
  strokeWidth = 1.75,
  spin = false,
  className,
  style,
  ...rest
}: IconProps) {
  const key = name.startsWith("codicon-") ? name.slice("codicon-".length) : name;
  const Glyph = ICON_MAP[key] ?? FALLBACK_ICON;
  return (
    <Glyph
      aria-hidden
      focusable="false"
      size={size}
      strokeWidth={strokeWidth}
      className={cn("xl-icon", key === "loading" && "xl-icon--loading", spin && "is-spinning", className)}
      style={style as CSSProperties}
      {...rest}
    />
  );
}

/** 判断某个语义名是否有对应图形（用于测试与调试） */
export function hasIcon(name: string): boolean {
  const key = name.startsWith("codicon-") ? name.slice("codicon-".length) : name;
  return key in ICON_MAP;
}

export { ICON_MAP };
