import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { decide } from '../extension/src/modules/gdpr/lib/minimum.js';

function decision(html, id = 'cookie-banner') {
  const { window } = new JSDOM('<div role="dialog" id="' + id + '">' + html + '</div>');
  try {
    const proto = window.HTMLElement.prototype;
    Object.defineProperty(proto, 'innerText', { get() { return this.textContent; } });
    proto.checkVisibility = function () { return !this.closest('[hidden]'); };
    proto.getClientRects = () => [{}];
    const step = decide(window.document.getElementById(id));
    return step && [step.action, step.el.id];
  } finally { window.close(); }
}

test('Prefer explicit rejection over settings or accepting essential cookies', () => {
  for (const [provider, label] of [['onetrust-banner-sdk', 'Tout refuser'], ['didomi-host', 'Continuer sans accepter'],
    ['CybotCookiebotDialog', 'Deny all'], ['qc-cmp2-container', 'Reject All'], ['cookie-banner', 'Alle ablehnen'],
    ['cookie-banner', 'Rechazar todas'], ['cookie-banner', 'Rifiuta tutti']]) {
    const html = '<button>Accept all</button><button>Necessary cookies only</button><button id="no">' + label + '</button>';
    assert.deepEqual(decision(html, provider), ['reject', 'no']);
  }
  assert.deepEqual(decision('Cookies <button id="n">Accepter uniquement les cookies nécessaires</button>'), ['necessary', 'n']);
});

test('Open preferences before looking at hidden choices', () => {
  assert.deepEqual(decision('Cookies <button id="m">Manage preferences</button><section hidden>' +
    '<input type="checkbox"><button>Save choices</button></section>'), ['manage', 'm']);
});

test('Disable optional purposes and opt out of legitimate interest before saving', () => {
  const html = 'Cookies <label><input disabled checked type="checkbox">Necessary</label>' +
    '<button role="switch" id="a" aria-checked="true" aria-label="Marketing"></button>' +
    '<label><input id="b" type="checkbox">Je m’oppose aux intérêts légitimes</label>' +
    '<button id="s">Enregistrer mes choix</button>';
  assert.deepEqual(decision(html), ['adjust', 'a']);
  const adsOff = html.replace('aria-checked="true"', 'aria-checked="false"');
  assert.deepEqual(decision(adsOff), ['adjust', 'b']);
  assert.deepEqual(decision(adsOff.replace('id="b"', 'id="b" checked')), ['save', 's']);
});

test('Do not decide on contracts, ambiguous dialogs, navigation or unknown switches', () => {
  for (const html of [
    'Cookies <button>Accepter les CGU</button><button>Tout refuser</button>',
    'Cookies & Terms of service <button>Reject all</button>',
    'Cookies <button>Allow all</button><button>Continue</button>',
    'Cookies <button hidden>Reject all</button><button>OK</button>',
    'Cookies <button aria-label="Accept all">Reject all</button>',
    'Cookies <button disabled>Tout refuser</button>',
    'Cookies <a href="/checkout" role="button">Reject all</a>',
    'Cookies <form><button>Reject all</button></form>',
    'Cookies <label><input type="checkbox" checked>Unknown</label><button>Save choices</button>',
    'Cookies <label><input type="checkbox" checked>Marketing</label><button>Accept all</button>',
    'Delete invoice <button>Reject all</button>'
  ]) assert.equal(decision(html), undefined, html);
});
