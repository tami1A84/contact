// パソコンの画面を、列に分けるための条件（foundation.desktop）。
// 分けるのは、マウスやトラックパッドで使う画面だけ。iPhone と iPad は、ここの条件に当たらない。
//   three：リスト・連絡先・カードの3列
//   two  ：リストと、連絡先かカードの2列
//   one  ：1枚（iPhone と同じ組み立て）
export const DESKTOP = '(hover: hover) and (pointer: fine)';
export const TWO = `${DESKTOP} and (min-width: 40em)`;
export const THREE = `${DESKTOP} and (min-width: 64em)`;

const matches = (query) => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(query).matches;
export const isDesktop = () => matches(DESKTOP);
export const deskMode = () => (matches(THREE) ? 'three' : matches(TWO) ? 'two' : 'one');
