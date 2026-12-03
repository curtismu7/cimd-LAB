import { beforeAll, describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Learn from './views/Learn.jsx';
import {
  PROBLEM, COMPARISON, NOT_FIXED, WHEN_TO_USE, SOURCES, CALC_DEFAULTS, clampInput, registrationMath,
} from './learn/content.js';

// A claim's source has to name at least one known source, so a reader can tell a document's words from the lab's own reasoning.
const KNOWN = ['RFC 7591', 'CIMD draft', 'MCP spec', 'Claude docs', 'PF docs', 'measured', 'reported', 'inference'];
const cites = (source) => KNOWN.some((name) => source.includes(name));

beforeAll(() => { Element.prototype.scrollIntoView = vi.fn(); });

describe('Learn content data', () => {
  it('has the expanded problem, a row-by-row comparison, what CIMD does not fix, and when to use which', () => {
    expect(PROBLEM.length).toBeGreaterThanOrEqual(6);
    expect(COMPARISON.length).toBeGreaterThanOrEqual(10);
    expect(NOT_FIXED.length).toBeGreaterThanOrEqual(4);
    expect(WHEN_TO_USE.length).toBeGreaterThanOrEqual(3);
  });

  it('every claim cites a known source, and every item has real text on both sides', () => {
    for (const item of [...PROBLEM, ...NOT_FIXED]) {
      expect(item.title.length).toBeGreaterThan(5);
      expect(item.text.length).toBeGreaterThan(60);
      expect(cites(item.source), `${item.title}: ${item.source}`).toBe(true);
    }
    for (const row of COMPARISON) {
      expect(row.dcr.length, `${row.topic} dcr`).toBeGreaterThan(15);
      expect(row.cimd.length, `${row.topic} cimd`).toBeGreaterThan(15);
      expect(cites(row.source), `${row.topic}: ${row.source}`).toBe(true);
    }
  });

  it('the legend defines every tag the claims use', () => {
    const legend = SOURCES.map(([name]) => name);
    for (const name of KNOWN) expect(legend, name).toContain(name);
  });

  it('never claims PingFederate can act as a CIMD client, and never presents the draft as an RFC', () => {
    const all = JSON.stringify({ PROBLEM, COMPARISON, NOT_FIXED, WHEN_TO_USE, SOURCES });
    expect(all).not.toMatch(/pingfederate (acts|can act) as a (cimd )?client/i);
    expect(all).toMatch(/Internet-Draft/);
    expect(all).not.toMatch(/CIMD[^.]{0,40}\bis (an )?RFC\b/);
  });

  it('keeps shipped text free of host names (the repo hygiene rule): sources are named, not linked', () => {
    expect(JSON.stringify({ PROBLEM, COMPARISON, NOT_FIXED, WHEN_TO_USE, SOURCES })).not.toMatch(/https?:\/\//);
  });
});

describe('registration illustration maths', () => {
  it('defaults: 10,000 people x 3 fresh connections = 30,000 DCR records; CIMD keeps none per client', () => {
    const r = registrationMath(CALC_DEFAULTS);
    expect(r.dcrRecords).toBe(30000);
    expect(r.cimdRecords).toBe(0);
    expect(r.cimdDocuments).toBe(5);
  });

  it('clamps to the limits and whole numbers; unreadable input falls back to the default', () => {
    expect(clampInput('people', -5)).toBe(1);
    expect(clampInput('people', 1e12)).toBe(10000000);
    expect(clampInput('perPerson', 2.9)).toBe(2);
    expect(clampInput('assistants', '')).toBe(1);
    expect(clampInput('people', 'abc')).toBe(CALC_DEFAULTS.people);
    expect(clampInput('people', NaN)).toBe(CALC_DEFAULTS.people);
    expect(clampInput('people', Infinity)).toBe(CALC_DEFAULTS.people);
    expect(clampInput('people', '1e3')).toBe(1000);
    expect(registrationMath({ people: 1e12, perPerson: 1000, assistants: 1 }).dcrRecords).toBe(10000000 * 1000);
    expect(Number.isSafeInteger(registrationMath({ people: 1e12, perPerson: 1e12, assistants: 1e12 }).dcrRecords)).toBe(true);
  });
});

describe('Learn view', () => {
  it('renders every problem item, comparison row and source tag as text in its own tab', async () => {
    const user = userEvent.setup();
    render(<Learn resetKey={0} />);
    await user.click(screen.getByRole('tab', { name: 'Registration problem' }));
    for (const item of PROBLEM) {
      expect(screen.getByRole('heading', { name: item.title, level: 3 })).toBeInTheDocument();
      expect(screen.getByText(item.text)).toBeInTheDocument();
      expect(screen.getByText(item.source)).toBeInTheDocument();
    }
    for (const name of ['An illustration: how many records?', 'With DCR', 'With CIMD']) expect(screen.getByRole('heading', { name, level: 3 })).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: 'DCR versus CIMD' }));
    for (const row of COMPARISON) {
      expect(screen.getByRole('heading', { name: row.topic, level: 3 })).toBeInTheDocument();
      const section = screen.getByRole('region', { name: row.topic });
      expect(within(section).getByText(row.dcr)).toBeInTheDocument();
      expect(within(section).getByText(row.cimd)).toBeInTheDocument();
      expect(within(section).getByText(row.source)).toBeInTheDocument();
    }
    await user.click(screen.getByRole('tab', { name: 'Sources' }));
    for (const [name] of SOURCES) expect(screen.getAllByText(name).length).toBeGreaterThan(0);
  });

  it('starts with one of the nine sections mounted and uses the ARIA tab pattern', async () => {
    const user = userEvent.setup();
    render(<Learn resetKey={0} />);
    const tabs = screen.getAllByRole('tab');
    expect(tabs).toHaveLength(9);
    const panel = screen.getByRole('tabpanel');
    expect(panel).toHaveAttribute('id', 'learn-panel');
    for (const tab of tabs) expect(document.getElementById(tab.getAttribute('aria-controls'))).toBe(panel);
    expect(tabs.filter((tab) => tab.tabIndex === 0)).toHaveLength(1);
    expect(screen.getByRole('heading', { name: 'What CIMD is' })).toBeInTheDocument();
    expect(screen.queryByTestId('registration-math')).not.toBeInTheDocument();
    const first = screen.getByRole('tab', { name: 'What CIMD is' });
    first.focus();
    // Attach after native focus: jsdom's focus reveal must not be mistaken for the explicit scroll after Home.
    const scrollIntoView = vi.fn();
    first.scrollIntoView = scrollIntoView;
    expect(first).toHaveAttribute('aria-controls', 'learn-panel');
    expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-labelledby', 'learn-tab-what');
    await user.keyboard('{ArrowRight}');
    const second = screen.getByRole('tab', { name: 'Registration problem' });
    expect(second).toHaveAttribute('aria-selected', 'true');
    expect(second).toHaveFocus();
    expect(second).toHaveAttribute('tabindex', '0');
    expect(first).toHaveAttribute('tabindex', '-1');
    expect(screen.getByTestId('registration-math')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'What CIMD is' })).not.toBeInTheDocument();
    expect(scrollIntoView).not.toHaveBeenCalled();
    await user.keyboard('{Home}');
    expect(first).toHaveAttribute('aria-selected', 'true');
    expect(first).toHaveFocus();
    expect(scrollIntoView).toHaveBeenCalledExactlyOnceWith({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
    await user.keyboard('{End}');
    expect(screen.getByRole('tab', { name: 'Sources' })).toHaveAttribute('aria-selected', 'true');
    await user.keyboard('{ArrowRight}');
    expect(first).toHaveAttribute('aria-selected', 'true');
    await user.keyboard('{ArrowLeft}');
    expect(screen.getByRole('tab', { name: 'Sources' })).toHaveAttribute('aria-selected', 'true');
  });

  it('arrows start from the focused topic even when it was not selected', async () => {
    const user = userEvent.setup();
    render(<Learn resetKey={0} />);
    await user.click(screen.getByRole('tab', { name: 'Sources' }));
    screen.getByRole('tab', { name: 'What CIMD is' }).focus();
    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('tab', { name: 'Registration problem' })).toHaveFocus();
    expect(screen.getByRole('tab', { name: 'Registration problem' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByTestId('registration-math')).toBeInTheDocument();
  });

  it('left and right arrows used in a field do not switch topics; a selected tab can be clicked repeatedly', async () => {
    const user = userEvent.setup();
    render(<Learn resetKey={0} />);
    const second = screen.getByRole('tab', { name: 'Registration problem' });
    await user.click(second);
    await user.click(second);
    expect(second).toHaveAttribute('aria-selected', 'true');
    expect(second).toHaveFocus();
    const people = screen.getByLabelText('People connecting');
    people.focus();
    await user.keyboard('{ArrowLeft}{ArrowRight}');
    expect(second).toHaveAttribute('aria-selected', 'true');
  });

  it('a top-level reset returns to the first topic', async () => {
    const user = userEvent.setup();
    const { rerender } = render(<Learn resetKey={0} />);
    await user.click(screen.getByRole('tab', { name: 'Sources' }));
    expect(screen.getByRole('heading', { name: 'Sources, and how to read the tags' })).toBeInTheDocument();
    rerender(<Learn resetKey={1} />);
    expect(screen.getByRole('heading', { name: 'What CIMD is' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Sources, and how to read the tags' })).not.toBeInTheDocument();
  });

  it('keeps the limitations, choice, document fields, validation rules and policy explanation in their own tabs', async () => {
    const user = userEvent.setup();
    const { container } = render(<Learn resetKey={0} />);
    const select = async (name) => {
      await user.click(screen.getByRole('tab', { name }));
      expect(container.querySelectorAll('h4')).toHaveLength(0);
    };
    await select('Limitations');
    for (const item of NOT_FIXED) {
      expect(screen.getByRole('heading', { name: item.title, level: 3 })).toBeInTheDocument();
      expect(screen.getByText(item.text)).toBeInTheDocument();
      expect(screen.getByText(item.source)).toBeInTheDocument();
    }
    await select('Which to use');
    for (const [when, use] of WHEN_TO_USE) {
      expect(screen.getByText(when)).toBeInTheDocument();
      expect(screen.getByText(use)).toBeInTheDocument();
    }
    await select('Document anatomy');
    for (const field of ['client_id', 'client_name', 'redirect_uris', 'token_endpoint_auth_method', 'logo_uri, policy_uri, tos_uri, jwks_uri']) expect(screen.getByText(field, { selector: 'dt code' })).toBeInTheDocument();
    expect(screen.getByText('Required. The https URL of this very document. Must equal the URL it was fetched from.')).toBeInTheDocument();
    await select('Validation rules');
    expect(screen.getAllByRole('listitem')).toHaveLength(6);
    expect(screen.getByText(/client_id is an https URL with a path/)).toBeInTheDocument();
    expect(screen.getByText(/Otherwise the server could be made to fetch from inside its own network/)).toBeInTheDocument();
    await select('No policy match');
    expect(screen.getByText(/PingFederate answers HTTP 400 on the authorize request and never fetches the document/)).toBeInTheDocument();
  });

  it('renders each section as inert text: no links, images or scripts come from it', async () => {
    const user = userEvent.setup();
    const { container } = render(<Learn resetKey={0} />);
    for (const name of ['What CIMD is', 'Registration problem', 'DCR versus CIMD', 'Limitations', 'Which to use', 'Document anatomy', 'Validation rules', 'No policy match', 'Sources']) {
      await user.click(screen.getByRole('tab', { name }));
      expect(container.querySelectorAll('a, img, script, iframe').length).toBe(0);
    }
  });

  it('the illustration updates as the numbers change and is labelled an illustration', async () => {
    const user = userEvent.setup();
    render(<Learn resetKey={0} />);
    await user.click(screen.getByRole('tab', { name: 'Registration problem' }));
    expect(screen.getByText(/not a measurement/i)).toBeInTheDocument();
    expect(screen.getByTestId('dcr-records')).toHaveTextContent('30,000');
    const people = screen.getByLabelText('People connecting');
    await user.clear(people);
    await user.type(people, '200');
    expect(screen.getByTestId('dcr-records')).toHaveTextContent('600');
    expect(screen.getByTestId('cimd-records')).toHaveTextContent('0');
  });

  it('hostile input in the illustration is clamped on blur, not trusted', async () => {
    const user = userEvent.setup();
    render(<Learn resetKey={0} />);
    await user.click(screen.getByRole('tab', { name: 'Registration problem' }));
    const people = screen.getByLabelText('People connecting');
    await user.clear(people);
    await user.type(people, '99999999999');
    await user.tab();
    expect(people).toHaveValue(10000000);
    expect(screen.getByTestId('dcr-records')).toHaveTextContent('30,000,000');
    await user.clear(people);
    await user.tab();
    expect(people).toHaveValue(1); // blank is the minimum, not a silent default
  });

  it('keeps the unverified statement about PingFederate as a CIMD client', async () => {
    const user = userEvent.setup();
    render(<Learn resetKey={0} />);
    await user.click(screen.getByRole('tab', { name: 'Sources' }));
    expect(screen.getByText(/UNVERIFIED and this lab does not claim it/i)).toBeInTheDocument();
  });
});
