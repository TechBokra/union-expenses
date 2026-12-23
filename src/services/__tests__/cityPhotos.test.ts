import { describe, expect, it } from 'vitest';
import { mergePhotos, type CityPhoto } from '../cityPhotos';

const defaults: CityPhoto[] = [
  { slot: 'hero', url: 'gate.jpg', caption: 'البوابة', hidden: false },
  { slot: 'photo1', url: 'one.jpg', caption: 'واحد', hidden: false },
];
const url = (p: string) => `https://files/${p}`;

describe('city photos', () => {
  it('shows the defaults when nothing was changed', () => {
    expect(mergePhotos([], url, defaults)).toEqual(defaults);
  });
  it('uses an uploaded picture for its own place only', () => {
    const [hero, one] = mergePhotos([{ slot: 'hero', path: 'new.jpg', caption: 'جديدة', hidden: false }], url, defaults);
    expect(hero).toEqual({ slot: 'hero', url: 'https://files/new.jpg', caption: 'جديدة', hidden: false, path: 'new.jpg' });
    expect(one).toEqual(defaults[1]);
  });
  it('keeps the default picture when only the caption or visibility changed', () => {
    const [hero] = mergePhotos([{ slot: 'hero', path: null, caption: '', hidden: true }], url, defaults);
    expect(hero).toMatchObject({ url: 'gate.jpg', caption: '', hidden: true });
  });
});
