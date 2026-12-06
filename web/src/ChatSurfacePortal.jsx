import { useImperativeHandle, useState } from 'react';
import { createPortal } from 'react-dom';

// One React-owned surface for inline and docked placement. AgentCompanion moves only this element;
// changing the portal container or rendering it in another React root would replace the conversation.
export default function ChatSurfacePortal({ children, ref: surfaceRef }) {
  const [surface] = useState(() => {
    const node = document.createElement('div');
    node.className = 'agent-chat-surface';
    node.dataset.testid = 'agent-chat-surface';
    return node;
  });
  useImperativeHandle(surfaceRef, () => surface, [surface]);
  return createPortal(children, surface);
}
