import { Button } from "../ui";
import { Icon } from "../ui/Icon";

export function SidebarEmpty({ onCreate }: { onCreate: () => void }) {
  return (
    <div className="xl-sidebar-empty">
      <span className="xl-sidebar-empty__icon" aria-hidden>
        <Icon name="server" />
      </span>
      <p className="xl-sidebar-empty__title">还没有服务器</p>
      <p className="xl-sidebar-empty__desc">支持密码与私钥登录</p>
      <Button variant="primary" icon="add" onClick={onCreate}>
        新建第一个连接
      </Button>
    </div>
  );
}
