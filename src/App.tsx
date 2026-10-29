import { useEffect } from "react";
import "@vscode/codicons/dist/codicon.css";
import "./index.css";
import { useServerStore } from "./stores/serverStore";
import { MainView } from "./views/MainView";

function App() {
  const loadServers = useServerStore((state) => state.load);

  // data-theme 由 main.tsx 与 uiStore 订阅同步写入（终端主题依赖时序）
  useEffect(() => {
    void loadServers();
  }, [loadServers]);

  return <MainView />;
}

export default App;
