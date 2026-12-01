import { IconContext } from "@phosphor-icons/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { queryClient } from "@/api/queries";
import { ToastProvider } from "@/components/ui/toast";
import { TooltipProvider } from "@/components/ui/tooltip";
import { App } from "./app";
import "./i18n";
import "./styles/glaze.css";

const root = document.getElementById("root");
if (!root) throw new Error("缺少 #root 挂载点");

createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <IconContext.Provider value={{ weight: "regular" }}>
        <TooltipProvider delay={160}>
          <ToastProvider position="bottom-right">
            <App />
          </ToastProvider>
        </TooltipProvider>
      </IconContext.Provider>
    </QueryClientProvider>
  </StrictMode>,
);
