"use client";
import { useEffect } from "react";
import { ToastProvider } from "./toast";
import { ConfirmProvider } from "./modal";

/**
 * Mount once in app/layout.js: enables useToast(), useSnackbar(), useConfirm(),
 * and loads @seip/bootstrap-material client helpers (Material ripple & window.MDL).
 *   <body><UIProvider>{children}</UIProvider></body>
 */
export function UIProvider({ toastPosition = "bottom-right", toastDuration = 4000, children }) {
  useEffect(() => {
    import("@seip/bootstrap-material").catch(() => {
      // Optional when loaded via CDN or omitted
    });
  }, []);

  return (
    <ToastProvider position={toastPosition} duration={toastDuration}>
      <ConfirmProvider>{children}</ConfirmProvider>
    </ToastProvider>
  );
}

export default UIProvider;
