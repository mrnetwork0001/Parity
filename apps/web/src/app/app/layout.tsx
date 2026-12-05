import "@/styles/console.css";
import "@/styles/console-motion.css";
import "@/styles/buy.css";

/**
 * Restores the sidebar's remembered state (and the forced rail below 1100 px) before the first
 * paint, so a folded sidebar does not flash open while the page hydrates. The aside carries
 * `suppressHydrationWarning` for exactly this attribute; React takes over in a layout effect.
 */
const SIDEBAR_STATE = `(function(){try{var s=document.getElementById("side");if(!s)return;var c=localStorage.getItem("parity.sidebar")==="collapsed"||!window.matchMedia("(min-width: 1100px)").matches;s.setAttribute("data-state",c?"collapsed":"open")}catch(e){}})();`;

export default function ConsoleLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <>
      {children}
      <script id="parity-sidebar-state" dangerouslySetInnerHTML={{ __html: SIDEBAR_STATE }} />
    </>
  );
}
