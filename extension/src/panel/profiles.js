import { normalizeLayout, validTools } from './dashboard.js';
import { trUi as t } from '../core/locale.js';

export const profiles = {
  personal: [t('Personal', 'Personnel'), [], []],
  dev: [t('Developer', 'Développement'), ['requests','traffic','api','jscode','toolbox'], ['net','page']],
  privacy: [t('Privacy', 'Confidentialité'), ['url-cleaner','gdpr','cookies','storage','security'], ['browser','tools']],
  media: [t('Media', 'Médias'), ['videos','downloads','media','studio','capture'], ['extract','tools']],
  office: [t('Office', 'Bureautique'), ['notes','markdown','capture','links','toolbox'], ['tools','extract']]
};

export const profileKey = id => Object.hasOwn(profiles, id) ? id : 'personal';

export function switchProfile(data, target) {
  const id = profileKey(target);
  const current = profileKey(data['panel:profile']);
  const saved = { ...data['panel:profiles'], [current]: {
    favs: validTools(data['panel:favs']), layout: normalizeLayout(data['panel:layout'])
  } };
  const [, favs, order] = profiles[id];
  return {
    'panel:profiles': saved, 'panel:profile': id,
    'panel:favs': validTools(saved[id]?.favs ?? favs),
    'panel:layout': normalizeLayout(saved[id]?.layout ?? { order, compact: id === 'dev' })
  };
}
