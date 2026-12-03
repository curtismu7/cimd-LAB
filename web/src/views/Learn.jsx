import { useEffect, useId, useRef, useState } from 'react';
import DiagramView from '../DiagramView.jsx';
import Json from '../components/JsonPane.jsx';
import {
  SOURCES, PROBLEM, COMPARISON, NOT_FIXED, WHEN_TO_USE, CALC_DEFAULTS, CALC_LIMITS, clampInput, registrationMath,
} from '../learn/content.js';

// The fields a reader checks first in a client metadata document (client_id is hot by default).
export const CIMD_HOT = ['redirect_uris', 'token_endpoint_auth_method', 'client_secret', 'jwks_uri'];

const FIELDS = [
  ['client_id', 'Required. The https URL of this very document. Must equal the URL it was fetched from.'],
  ['client_name', 'Shown to the user on the consent screen.'],
  ['client_uri', 'The client\'s home page. Should share the host of client_id.'],
  ['redirect_uris', 'Required. Where a code may be sent. A request naming any other address is refused.'],
  ['grant_types / response_types', 'What the client will do, usually authorization_code and code.'],
  ['token_endpoint_auth_method', 'Use none for a public document. A shared-secret method cannot work, because the document is public.'],
  ['logo_uri, policy_uri, tos_uri, jwks_uri', 'Optional links. They should be https.'],
];

const RULES = [
  ['client_id is an https URL with a path, with no fragment, query or credentials', 'The URL is the identity. Anything ambiguous would let two parties claim one id.'],
  ['client_id equals the URL the document was fetched from', 'Otherwise a document could claim to be someone else.'],
  ['redirect_uris is a non-empty array of unique strings', 'Codes only ever go to addresses the owner of the document listed.'],
  ['No client secret and no shared-secret auth method', 'The document is public, so a secret in it is published to everyone.'],
  ['The document is JSON, small, and arrives without a redirect', 'Bounds the work a stranger can make the server do, and stops a hop to somewhere else.'],
  ['The URL does not point at a private or cloud-metadata address', 'Otherwise the server could be made to fetch from inside its own network (SSRF).'],
];


const fmt = (n) => n.toLocaleString('en-US');

const SECTIONS = [
  ['what', 'What CIMD is'],
  ['problem', 'Registration problem'],
  ['comparison', 'DCR versus CIMD'],
  ['limits', 'Limitations'],
  ['choose', 'Which to use'],
  ['anatomy', 'Document anatomy'],
  ['validation', 'Validation rules'],
  ['pf', 'No policy match'],
  ['sources', 'Sources'],
];

function Source({ children }) {
  return <p className="src"><span className="src-label">Source</span> {children}</p>;
}

// An illustration of one documented behaviour, not a measurement: a client that registers on every fresh connection
// leaves one stored record per connection; CIMD leaves none per client on the server.
function RegistrationMath() {
  const id = useId();
  const [raw, setRaw] = useState(CALC_DEFAULTS);
  const result = registrationMath(raw);
  const field = (key, label) => (
    <label htmlFor={`${id}-${key}`} className="calc-field">
      <span>{label}</span>
      <input
        id={`${id}-${key}`}
        type="number"
        inputMode="numeric"
        min={CALC_LIMITS[key][0]}
        max={CALC_LIMITS[key][1]}
        value={raw[key]}
        onChange={(e) => setRaw((r) => ({ ...r, [key]: e.target.value }))}
        onBlur={() => setRaw((r) => ({ ...r, [key]: clampInput(key, r[key]) }))}
      />
    </label>
  );
  return (
    <div className="card calc" data-testid="registration-math">
      <h3>An illustration: how many records?</h3>
      <p className="hint">
        Illustration, not a measurement. It uses the one behaviour Anthropic's documentation states: with DCR, Claude registers a
        new client on every fresh connection.
      </p>
      <div className="calc-inputs">
        {field('people', 'People connecting')}
        {field('perPerson', 'Fresh connections per person')}
        {field('assistants', 'Different assistants (client software)')}
      </div>
      <div className="two-col calc-out" role="status" aria-live="polite">
        <div>
          <h3>With DCR</h3>
          <p><strong data-testid="dcr-records">{fmt(result.dcrRecords)}</strong> registrations stored on the server, each one to be found and cleaned up later.</p>
        </div>
        <div>
          <h3>With CIMD</h3>
          <p><strong data-testid="cimd-records">{fmt(result.cimdRecords)}</strong> per-client records on the server. The assistants publish <strong data-testid="cimd-docs">{fmt(result.cimdDocuments)}</strong> documents between them, owned by the assistants.</p>
        </div>
      </div>
    </div>
  );
}

function LearnSectionTabs({ selected, onSelect }) {
  const refs = useRef([]);
  const select = (index) => {
    onSelect(SECTIONS[index][0]);
    const tab = refs.current[index];
    tab?.focus();
    // Native focus may reveal only preceding content, leaving a Home-selected first tab partly clipped.
    tab?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
  };
  const onKeyDown = (event) => {
    // Programmatic focus can be on a topic that is not selected yet; start from the focused tab, not stale selection state.
    const focused = SECTIONS.findIndex(([id]) => event.target.id === `learn-tab-${id}`);
    const here = focused >= 0 ? focused : SECTIONS.findIndex(([id]) => id === selected);
    const next = { ArrowRight: (here + 1) % SECTIONS.length, ArrowLeft: (here - 1 + SECTIONS.length) % SECTIONS.length, Home: 0, End: SECTIONS.length - 1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    event.stopPropagation();
    select(next);
  };
  const onClick = (index, event) => {
    onSelect(SECTIONS[index][0]);
    // Shared tab styling removes a pointer click's focus by design; retain the ARIA tab pattern in this component.
    event.currentTarget.focus();
  };
  return (
    <nav className="learn-tabs" role="tablist" aria-label="Learn topics" onKeyDown={onKeyDown}>
      {SECTIONS.map(([id, label], index) => (
        <button
          key={id}
          type="button"
          role="tab"
          id={`learn-tab-${id}`}
          ref={(node) => { refs.current[index] = node; }}
          aria-selected={selected === id}
          aria-controls="learn-panel"
          title={label}
          tabIndex={selected === id ? 0 : -1}
          onClick={(event) => onClick(index, event)}
        ><span aria-hidden="true">{index + 1}</span>{label}</button>
      ))}
    </nav>
  );
}

export default function Learn({ resetKey }) {
  const [section, setSection] = useState(SECTIONS[0][0]);
  useEffect(() => { if (resetKey) setSection(SECTIONS[0][0]); }, [resetKey]);
  return (
    <div className="view" key={resetKey}>
      <LearnSectionTabs selected={section} onSelect={setSection} />
      <div className="learn-panel" role="tabpanel" id="learn-panel" aria-labelledby={`learn-tab-${section}`} tabIndex={0}>
      {section === 'what' && <>
      <h2 data-n="1">What CIMD is</h2>
      <p>
        An OAuth Client ID Metadata Document (CIMD) lets a client use an https URL as its client_id.
        The authorization server fetches the JSON document behind that URL and reads the client's name, redirect addresses and
        settings from it. The client is never registered with the server beforehand.
      </p>
      </>}
      {section === 'problem' && <>
      <h2 data-n="2">The registration problem, in full</h2>
      <p>
        Every OAuth client has to tell a server who it is before the flow starts. Three ways to do that exist today:
        a person registers the client by hand, the client registers itself (DCR), or the client points at a document it owns (CIMD).
        The first does not work when a client meets servers nobody planned for. The rest of this section is about why the second is not enough.
      </p>
      <ol className="problem">
        {PROBLEM.map((item) => (
          <li key={item.title}>
            <h3>{item.title}</h3>
            <p>{item.text}</p>
            <Source>{item.source}</Source>
          </li>
        ))}
      </ol>
      <RegistrationMath />
      </>}

      {section === 'comparison' && <>
      <h2 data-n="3">DCR versus CIMD, row by row</h2>
      <p>
        In one line: with DCR the server hands out the id and keeps a record; with CIMD the client already has an id, which is the
        address of a document it owns, and the server reads that document when it needs it.
      </p>
      <div className="cmp">
        {COMPARISON.map((row) => (
          <section key={row.topic} className="cmp-row" aria-label={row.topic}>
            <h3>{row.topic}</h3>
            <div className="cmp-cols">
              <div><span className="cmp-tag">DCR</span><p>{row.dcr}</p></div>
              <div><span className="cmp-tag cmp-tag-cimd">CIMD</span><p>{row.cimd}</p></div>
            </div>
            <Source>{row.source}</Source>
          </section>
        ))}
      </div>
      <DiagramView id="cimd-vs-dcr" resetKey={resetKey}>
        {(simulate) => <button type="button" className="primary" onClick={simulate}>Simulate</button>}
      </DiagramView>
      </>}

      {section === 'limits' && <>
      <h2 data-n="4">What CIMD does not fix</h2>
      <ul className="problem">
        {NOT_FIXED.map((item) => (
          <li key={item.title}>
            <h3>{item.title}</h3>
            <p>{item.text}</p>
            <Source>{item.source}</Source>
          </li>
        ))}
      </ul>
      </>}

      {section === 'choose' && <>
      <h2 data-n="5">Which one to use</h2>
      <dl className="fields">
        {WHEN_TO_USE.map(([when, use]) => <div key={when}><dt>{when}</dt><dd>{use}</dd></div>)}
      </dl>
      </>}

      {section === 'anatomy' && <>
      <h2 data-n="6">Anatomy of a document</h2>
      <Json label="Client ID Metadata Document" hot={CIMD_HOT} value={`{
  "client_id": "https://app.example/oauth/client.json",
  "client_name": "Sample app",
  "client_uri": "https://app.example",
  "redirect_uris": ["https://app.example/callback"],
  "token_endpoint_auth_method": "none"
}`} />
      <dl className="fields">
        {FIELDS.map(([name, text]) => <div key={name}><dt><code>{name}</code></dt><dd>{text}</dd></div>)}
      </dl>
      </>}

      {section === 'validation' && <>
      <h2 data-n="7">The validation rules this lab applies, and why</h2>
      <ul className="rules">
        {RULES.map(([rule, why]) => <li key={rule}><strong>{rule}.</strong> {why}</li>)}
      </ul>
      </>}

      {section === 'pf' && <>
      <h2 data-n="8">What PingFederate does when no policy matches</h2>
      <p>
        PingFederate only fetches a client's document when an enabled CIMD policy matches the client_id URL, and a policy takes one metadata URL.
        When no policy matches, PingFederate answers HTTP 400 on the authorize request and never fetches the document.
        The lab shows this as the <code>rejected</code> verdict.
      </p>
      </>}

      {section === 'sources' && <>
      <h2 data-n="9">Sources, and how to read the tags</h2>
      <p className="hint">Read on 2026-10-29. A tag on a claim names where it comes from; "inference" means the lab reasoned it out and no source says it.</p>
      <dl className="fields">
        {SOURCES.map(([name, text]) => <div key={name}><dt>{name}</dt><dd>{text}</dd></div>)}
      </dl>
      <p className="hint">
        Scope: in the PingFederate view the lab is the client and PingFederate is the server. Whether PingFederate can itself act as a CIMD client
        is UNVERIFIED and this lab does not claim it.
      </p>
      </>}
      </div>
    </div>
  );
}
