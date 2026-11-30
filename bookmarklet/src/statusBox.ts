// The one small box the bookmarklet shows on the YouTube page. Built with createElement, textContent and style
// properties only: YouTube's Trusted Types and content security policy refuse markup strings and inline style text.
const BOX_ID = "wlo-bookmarklet-status";

type Tone ="info" | "done" | "error";

export interface StatusBox {
  setText(text: string, tone?: Tone): void;
  /** Shows a button under the text; null hides it. */
  setAction(label: string | null, onClick?: () => void): void;
  remove(): void;
}

const TONE_COLOURS: Record<Tone, string> = { info: "#ffffff", done: "#9be39b", error: "#ffb3a7" };

/** Puts the box on the page (replacing any left by an earlier run); `onClose` runs when its close control is clicked. */
export function createStatusBox(document: Document, onClose: () => void): StatusBox {
  document.getElementById(BOX_ID)?.remove();

  const box = document.createElement("div");
  box.id = BOX_ID;
  box.setAttribute("role", "status");
  Object.assign(box.style, {
    position: "fixed",
    right: "16px",
    bottom: "16px",
    zIndex: "2147483647",
    maxWidth: "340px",
    padding: "12px 36px 12px 14px",
    borderRadius: "10px",
    background: "#1f2430",
    color: "#ffffff",
    font: "14px/1.4 system-ui, sans-serif",
    boxShadow: "0 4px 18px rgba(0,0,0,0.4)",
  });

  const text = document.createElement("div");
  box.append(text);

  const action = document.createElement("button");
  action.type = "button";
  Object.assign(action.style, {
    display: "none",
    marginTop: "8px",
    padding: "6px 12px",
    border: "0",
    borderRadius: "6px",
    background: "#ffffff",
    color: "#1f2430",
    font: "inherit",
    cursor: "pointer",
  });
  box.append(action);

  const close = document.createElement("button");
  close.type = "button";
  close.textContent = "×";
  close.setAttribute("aria-label", "Close the Watch Later import box");
  Object.assign(close.style, {
    position: "absolute",
    top: "6px",
    right: "8px",
    border: "0",
    background: "transparent",
    color: "#ffffff",
    font: "20px/1 system-ui, sans-serif",
    cursor: "pointer",
  });
  close.addEventListener("click", onClose);
  box.append(close);

  document.body.append(box);

  return {
    setText(message, tone = "info") {
      text.textContent = message;
      text.style.color = TONE_COLOURS[tone];
    },
    setAction(label, onClick) {
      action.textContent = label ?? "";
      action.style.display = label === null ? "none" : "inline-block";
      action.onclick = label === null || !onClick ? null : () => onClick();
      // On a long list the box sits after thousands of rows, so a keyboard user could not otherwise reach the button.
      if (label !== null) action.focus();
    },
    remove() {
      box.remove();
    },
  };
}
