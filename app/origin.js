// パスキーを新しく作ってよい場所。オーナーの決定（2026-12-19）：本番のドメインだけ。
// 本番のドメインは www.ncontacts.xyz。新しいドメインだけにし、旧ドメイン（contact-murex-three.vercel.app）では作らない。
// テストと開発のため、localhost は例外（パスキーは localhost でも動く）。本番のドメインが変わったら、ここを直す。
//
// atwig.xyz への引っ越し（オーナーの決定、2026-12-21。issue #20）：
// 4つのアプリ（連絡先・メッセージ・ポスト・リレー）を atwig.xyz のサブドメインにまとめ、パスキーを atwig.xyz の1つにする。
// contact.atwig.xyz で動くときだけ、rpId を atwig.xyz にし、ほかのアプリへのリンクも atwig.xyz のサブドメインに向ける。
// 今のドメイン（www.ncontacts.xyz）での動きは変えない（rpId はホスト名のまま。リンクも今の本番のドメイン）。
export const PRODUCTION_HOST = 'www.ncontacts.xyz';
const DEVELOPMENT_HOSTS = ['localhost'];

export const FAMILY_DOMAIN = 'atwig.xyz';
// atwig.xyz のサブドメイン（オーナーの決定、2026-12-21）
export const FAMILY_HOSTS = Object.freeze({
  contact: 'contact.atwig.xyz',
  message: 'message.atwig.xyz',
  post: 'post.atwig.xyz',
  relay: 'relay.atwig.xyz',
});
// 今の本番のドメイン
const CURRENT_HOSTS = Object.freeze({
  contact: PRODUCTION_HOST,
  message: 'www.nmessage.xyz',
  post: 'www.npost.xyz',
  relay: 'www.arelay.xyz',
});

function hereHostname() {
  return globalThis.location?.hostname ?? '';
}

// atwig.xyz のサブドメインで動いているか
export function onFamilyDomain(hostname = hereHostname()) {
  return hostname === FAMILY_HOSTS.contact;
}

// パスキーの rpId。contact.atwig.xyz では atwig.xyz（4つのアプリで共通）。ほかはホスト名のまま
export function rpIdFor(hostname = hereHostname()) {
  return onFamilyDomain(hostname) ? FAMILY_DOMAIN : hostname;
}

// ほかのアプリ（と、このアプリ）の https の origin。atwig.xyz で動くときは atwig.xyz のサブドメイン
export function appOrigin(app, hostname = hereHostname()) {
  const hosts = onFamilyDomain(hostname) ? FAMILY_HOSTS : CURRENT_HOSTS;
  return `https://${hosts[app]}`;
}

export function canCreatePasskey(hostname) {
  return hostname === PRODUCTION_HOST || onFamilyDomain(hostname) || DEVELOPMENT_HOSTS.includes(hostname);
}
