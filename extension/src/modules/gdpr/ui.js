// GDPR module: consent, cookie banner, trackers and cookies, with a "cold test" (no cookies).
import { h } from '../../core/dom.js';
import { hostOf, waitForLoad } from '../../core/page.js';
import { downloadJson, fileStem } from '../../core/export.js';
import { add, card, stat, statsRow, notice, kv, small, btn, findings, scoreOf, runInPage, pageTool } from '../../core/ui.js';
import { recordScore } from '../../core/history.js';
import { classify, siteOf } from '../cookies/lib/cookies.js';
import { consentPanel } from './consent-panel.js';
import { analyzeConsent, collectConsent } from './lib/gdpr.js';

export async function peek() { return null; }

async function siteCookies(url) {
  const host = new URL(url).hostname;
  const own = await chrome.cookies.getAll({ domain: siteOf(host) });
  return own.map((c) => ({ ...c, category: classify(c.name).category }));
}

export function mount(root, ctx) {
  const dispose = consentPanel(root, ctx);
  const ui = { cold: false, confirm: false };
  const tool = pageTool(root, ctx, {
    cls: 'gdpr',
    label: 'Analyze consent',
    collect: async (tab) => {
      const p = await runInPage(tab.id, collectConsent, [], 'MAIN');
      const cookies = await siteCookies(tab.url);
      const r = analyzeConsent(p, cookies, { cold: ui.cold });
      const out = { p, cookies, ...r, cold: ui.cold, score: scoreOf(r.findings), host: hostOf(tab.url) };
      recordScore(tab.url, 'gdpr', out.score, { cold: ui.cold }).catch(() => {});
      return out;
    },
    render(body, d) {
      ui.cold = false;
      add(body, statsRow(stat(d.score + '/100', 'score'), stat(d.trackers.length, 'trackers'), stat(d.trackCookies.length, 'tracking cookies'), stat(d.p.cmps.length ? 'yes' : 'no', 'manager')));
      if (d.cold) add(body, notice('Cold test result: the page was reloaded without the site\'s cookies, before any click on the banner.'));
      add(body, card('Findings', d.findings.length, findings(d.findings, { ctx, empty: 'Nothing to report on what can be seen automatically.' })));
      add(body, card('Consent', null, kv([['Manager', d.p.cmps.join(', ') || 'None recognized'], ['Visible banner', d.p.banner ? 'Yes' : 'No'], ['Accept button', d.p.accept.join(', ')], ['Reject button', d.p.reject.join(', ')], ['Customize', d.p.settings.join(', ')], ['Privacy policy', d.p.privacy ? 'Link present' : 'Missing'], ['Legal notice', d.p.legal ? 'Link present' : 'Missing']])));
      if (d.trackers.length) add(body, card('Loaded trackers', d.trackers.length, kv(d.trackers.map((t) => [t.name, t.host + ' · ' + ({ ads: 'advertising', analytics: 'analytics', session: 'session recording', tag: 'tag manager' })[t.kind]]))));
      add(body, card('Cold test', null, h('p', null, 'Clears this site\'s cookies, reloads the page and analyzes right away, before you click the banner: this is what a new visitor sees.'),
        btn(ui.confirm ? 'Confirm: clear and reload' : 'Run the cold test', coldTest, { kind: ui.confirm ? 'danger solid' : 'danger' }), small('You will be logged out of this site. Cookies from other (third-party) sites are not cleared.')));
      add(body, h('div', { class: 'row' }, btn('Export (JSON)', () => downloadJson(fileStem(d.host, 'gdpr'), { url: d.p.url, cold_test: d.cold, findings: d.findings, consent: d.p, trackers: d.trackers, cookies: d.cookies.map((c) => ({ name: c.name, domain: c.domain, category: c.category })) }), { ic: 'download' })));
      add(body, small('Automatic, indicative analysis: it does not replace a legal audit.'));
    },
    foot: 'Reads the page, its resources and the site\'s cookies. Nothing is sent outside.',
  });

  async function coldTest() {
    if (!ui.confirm) { ui.confirm = true; setTimeout(() => { ui.confirm = false; tool.api.redraw(); }, 4000); return tool.api.redraw(); }
    ui.confirm = false;
    const tab = tool.api.st.tab;
    try {
      for (const c of await chrome.cookies.getAll({ domain: siteOf(new URL(tab.url).hostname) })) await chrome.cookies.remove({ url: (c.secure ? 'https://' : 'http://') + c.domain.replace(/^\./, '') + c.path, name: c.name, ...(c.storeId ? { storeId: c.storeId } : {}) }).catch(() => {});
      await runInPage(tab.id, () => { try { localStorage.clear(); sessionStorage.clear(); } catch { /* blocked */ } return true; }).catch(() => {});
      await chrome.storage.session.set({ ['consent:audit:' + tab.id]: Date.now() + 30000 });
      await chrome.tabs.reload(tab.id);
      await waitForLoad(tab.id, 20000);
      await new Promise((r) => setTimeout(r, 2500));
      ui.cold = true;
      tool.api.analyse();
    } catch (e) { ctx.toast(e.message, 'error'); }
  }

  return { unmount() { dispose(); tool.unmount(); } };
}
