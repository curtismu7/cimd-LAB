import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import './standalone-ui.css';
import './th-bridge.css';
import './top-menu/top-menu.css';
import './console-shell/top-menu.css';
import './agent-run/agent-run.css';
import './agent-run/console.css';
import './agent-run/consumer.css';
import './evidence/evidence.css';
import './components/JsonPane.css';
import './components/VerifyMark.css';
import './diagram-kit/controls/diagram-controls.css';
import './app.css';
import './chat-agent/chat-agent.css';
import './story/story.css';

createRoot(document.getElementById('root')).render(<App />);
