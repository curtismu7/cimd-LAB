import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import './standalone-ui.css';
import './th-bridge.css';
import './top-menu/top-menu.css';
import './components/JsonPane.css';
import './agent-run/ping-spinner.css';
import './agent-run/agent-run.css';
import './agent-run/consumer.css';
import './evidence/evidence.css';
import './diagram-kit/diagram-kit.css';
import './components/VerifyMark.css';
import './diagram-kit/controls/diagram-controls.css';
import './app.css';
import './chat-agent/chat-agent.css';
import './story/story.css';

createRoot(document.getElementById('root')).render(<App />);
