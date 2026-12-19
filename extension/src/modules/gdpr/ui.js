import { trUi } from '../../core/locale.js';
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
    label: trUi('Analyze consent', "Analyser le consentement"),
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
      add(body, statsRow(stat(d.score + '/100', 'score'), stat(d.trackers.length, trUi('trackers', "traceurs")), stat(d.trackCookies.length, trUi('tracking cookies', "cookies de suivi")), stat(d.p.cmps.length ? trUi('yes', "oui") : trUi('no', "non"), trUi('manager', "gestionnaire"))));
      if (d.cold) add(body, notice(trUi('Cold test result: the page was reloaded without the site\'s cookies, before any click on the banner.', "Résultat du test à froid : la page a été rechargée sans cookie du site, avant tout clic sur la bannière.")));
      add(body, card(trUi('Findings', "Constats"), d.findings.length, findings(d.findings, { ctx, empty: trUi('Nothing to report on what can be seen automatically.', "Rien à signaler sur ce qui est visible automatiquement.") })));
      add(body, card(trUi('Consent', "Consentement"), null, kv([[trUi('Manager', "Gestionnaire"), d.p.cmps.join(', ') || trUi('None recognized', "Aucun reconnu")], [trUi('Visible banner', "Bannière visible"), d.p.banner ? trUi('Yes', "Oui") : trUi('No', "Non")], [trUi('Accept button', "Bouton accepter"), d.p.accept.join(', ')], [trUi('Reject button', "Bouton refuser"), d.p.reject.join(', ')], [trUi('Customize', "Personnaliser"), d.p.settings.join(', ')], [trUi('Privacy policy', "Politique de confidentialité"), d.p.privacy ? trUi('Link present', "Lien présent") : trUi('Missing', "Absent")], [trUi('Legal notice', "Mentions légales"), d.p.legal ? trUi('Link present', "Lien présent") : trUi('Missing', "Absent")]])));
      if (d.trackers.length) add(body, card(trUi('Loaded trackers', "Traceurs chargés"), d.trackers.length, kv(d.trackers.map((t) => [t.name, t.host + ' · ' + ({ ads: trUi('advertising', "publicité"), analytics: trUi('analytics', "mesure"), session: trUi('session recording', "enregistrement de session"), tag: trUi('tag manager', "gestionnaire de balises") })[t.kind]]))));
      add(body, card(trUi('Cold test', "Test à froid"), null, h('p', null, trUi('Clears this site\'s cookies, reloads the page and analyzes right away, before you click the banner: this is what a new visitor sees.', "Efface les cookies de ce site, recharge la page et analyse tout de suite, avant que tu cliques sur la bannière : c'est ce que voit un nouveau visiteur.")),
        btn(ui.confirm ? trUi('Confirm: clear and reload', "Confirmer : effacer et recharger") : trUi('Run the cold test', "Lancer le test à froid"), coldTest, { kind: ui.confirm ? 'danger solid' : 'danger' }), small(trUi('You will be logged out of this site. Cookies from other (third-party) sites are not cleared.', "Tu seras déconnecté de ce site. Les cookies d'autres sites (tiers) ne sont pas effacés."))));
      add(body, h('div', { class: 'row' }, btn(trUi('Export (JSON)', "Exporter (JSON)"), () => downloadJson(fileStem(d.host, 'gdpr'), { url: d.p.url, cold_test: d.cold, findings: d.findings, consent: d.p, trackers: d.trackers, cookies: d.cookies.map((c) => ({ name: c.name, domain: c.domain, category: c.category })) }), { ic: 'download' })));
      add(body, small(trUi('Automatic, indicative analysis: it does not replace a legal audit.', "Analyse automatique et indicative : elle ne remplace pas un audit juridique.")));
    },
    foot: trUi('Reads the page, its resources and the site\'s cookies. Nothing is sent outside.', "Lit la page, ses ressources et les cookies du site. Rien n'est envoyé à l'extérieur."),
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
