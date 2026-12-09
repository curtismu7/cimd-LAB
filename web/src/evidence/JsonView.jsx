import JsonPane from '../components/JsonPane.jsx';

// CIMD's existing panes already offer coordinated Form and JSON views.
// Preserve them instead of introducing a second local presentation.
export default function JsonView({ data, label = 'Response body' }) {
  if (data === undefined) return null;
  return <JsonPane title={label} value={data} />;
}
