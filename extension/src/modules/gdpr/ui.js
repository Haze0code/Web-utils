// Module RGPD : consentement, bannière cookies, traceurs et cookies, avec un « test à froid » (sans cookies).
import { h } from '../../core/dom.js';
import { hostOf, waitForLoad } from '../../core/page.js';
import { downloadJson, fileStem } from '../../core/export.js';
import { add, card, stat, statsRow, notice, kv, small, btn, findings, scoreOf, runInPage, pageTool } from '../../core/ui.js';
import { recordScore } from '../../core/history.js';
import { classify, siteOf } from '../cookies/lib/cookies.js';
import { analyzeConsent, collectConsent } from './lib/gdpr.js';

export async function peek() { return null; }

async function siteCookies(url) {
  const host = new URL(url).hostname;
  const own = await chrome.cookies.getAll({ domain: siteOf(host) });
  return own.map((c) => ({ ...c, category: classify(c.name).category }));
}

export function mount(root, ctx) {
  const ui = { cold: false, confirm: false };
  const tool = pageTool(root, ctx, {
    cls: 'gdpr',
    label: 'Analyser le consentement',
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
      add(body, statsRow(stat(d.score + '/100', 'score'), stat(d.trackers.length, 'traceurs'), stat(d.trackCookies.length, 'cookies de suivi'), stat(d.p.cmps.length ? 'oui' : 'non', 'gestionnaire')));
      if (d.cold) add(body, notice('Résultat du test à froid : la page a été rechargée sans cookie du site, avant tout clic sur la bannière.'));
      add(body, card('Constats', d.findings.length, findings(d.findings, { ctx, empty: 'Rien à signaler sur ce qui est visible automatiquement.' })));
      add(body, card('Consentement', null, kv([['Gestionnaire', d.p.cmps.join(', ') || 'Aucun reconnu'], ['Bannière visible', d.p.banner ? 'Oui' : 'Non'], ['Bouton accepter', d.p.accept.join(', ')], ['Bouton refuser', d.p.reject.join(', ')], ['Personnaliser', d.p.settings.join(', ')], ['Politique de confidentialité', d.p.privacy ? 'Lien présent' : 'Absent'], ['Mentions légales', d.p.legal ? 'Lien présent' : 'Absent']])));
      if (d.trackers.length) add(body, card('Traceurs chargés', d.trackers.length, kv(d.trackers.map((t) => [t.name, t.host + ' · ' + ({ ads: 'publicité', analytics: 'mesure', session: 'enregistrement de session', tag: 'gestionnaire de balises' })[t.kind]]))));
      add(body, card('Test à froid', null, h('p', null, 'Efface les cookies de ce site, recharge la page et analyse tout de suite, avant que tu cliques sur la bannière : c\'est ce que voit un nouveau visiteur.'),
        btn(ui.confirm ? 'Confirmer : effacer et recharger' : 'Lancer le test à froid', coldTest, { kind: ui.confirm ? 'danger solid' : 'danger' }), small('Tu seras déconnecté de ce site. Les cookies d\'autres sites (tiers) ne sont pas effacés.')));
      add(body, h('div', { class: 'row' }, btn('Exporter (JSON)', () => downloadJson(fileStem(d.host, 'rgpd'), { url: d.p.url, test_a_froid: d.cold, constats: d.findings, consentement: d.p, traceurs: d.trackers, cookies: d.cookies.map((c) => ({ nom: c.name, domaine: c.domain, categorie: c.category })) }), { ic: 'download' })));
      add(body, small('Analyse automatique et indicative : elle ne remplace pas un audit juridique.'));
    },
    foot: 'Lit la page, ses ressources et les cookies du site. Rien n\'est envoyé à l\'extérieur.',
  });

  async function coldTest() {
    if (!ui.confirm) { ui.confirm = true; setTimeout(() => { ui.confirm = false; tool.api.redraw(); }, 4000); return tool.api.redraw(); }
    ui.confirm = false;
    const tab = tool.api.st.tab;
    try {
      for (const c of await chrome.cookies.getAll({ domain: siteOf(new URL(tab.url).hostname) })) await chrome.cookies.remove({ url: (c.secure ? 'https://' : 'http://') + c.domain.replace(/^\./, '') + c.path, name: c.name, ...(c.storeId ? { storeId: c.storeId } : {}) }).catch(() => {});
      await runInPage(tab.id, () => { try { localStorage.clear(); sessionStorage.clear(); } catch { /* bloqué */ } return true; }).catch(() => {});
      await chrome.tabs.reload(tab.id);
      await waitForLoad(tab.id, 20000);
      await new Promise((r) => setTimeout(r, 2500));
      ui.cold = true;
      tool.api.analyse();
    } catch (e) { ctx.toast(e.message, 'error'); }
  }

  return { unmount: tool.unmount };
}
