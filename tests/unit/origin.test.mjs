// atwig.xyz への引っ越し（app/origin.js）。contact.atwig.xyz のときだけ rpId とリンクが変わり、今のドメインでは変わらない。
import test from 'node:test';
import assert from 'node:assert/strict';
import { appOrigin, canCreatePasskey, onFamilyDomain, rpIdFor } from '../../app/origin.js';
import { messageThreadUrl } from '../../app/message-link.js';
import { postPersonUrl } from '../../app/post-link.js';
import { addLinkFor } from '../../app/add-link.js';
import { npubOf } from '../../app/format.js';

const HEX = 'b'.repeat(64);

test('contact.atwig.xyz では、パスキーの rpId は atwig.xyz（4つのアプリで共通）', () => {
  assert.equal(onFamilyDomain('contact.atwig.xyz'), true);
  assert.equal(rpIdFor('contact.atwig.xyz'), 'atwig.xyz');
});

test('今のドメインと localhost では、rpId はホスト名のまま', () => {
  assert.equal(rpIdFor('www.ncontacts.xyz'), 'www.ncontacts.xyz');
  assert.equal(rpIdFor('localhost'), 'localhost');
  assert.equal(onFamilyDomain('www.atwig.xyz'), false);
  assert.equal(onFamilyDomain('evil-atwig.xyz'), false);
});

test('パスキーを作ってよいのは、今の本番・contact.atwig.xyz・localhost だけ', () => {
  assert.equal(canCreatePasskey('www.ncontacts.xyz'), true);
  assert.equal(canCreatePasskey('contact.atwig.xyz'), true);
  assert.equal(canCreatePasskey('localhost'), true);
  assert.equal(canCreatePasskey('message.atwig.xyz'), false);
  assert.equal(canCreatePasskey('contact-murex-three.vercel.app'), false);
});

test('ほかのアプリへのリンク：atwig.xyz では atwig.xyz のサブドメイン、今のドメインでは今の本番', () => {
  assert.equal(appOrigin('message', 'contact.atwig.xyz'), 'https://message.atwig.xyz');
  assert.equal(appOrigin('post', 'contact.atwig.xyz'), 'https://post.atwig.xyz');
  assert.equal(appOrigin('message', 'www.ncontacts.xyz'), 'https://www.nmessage.xyz');
  assert.equal(appOrigin('post', 'www.ncontacts.xyz'), 'https://www.npost.xyz');
  assert.equal(messageThreadUrl(HEX, 'contact.atwig.xyz'), `https://message.atwig.xyz/#/c/${npubOf(HEX)}`);
  assert.equal(postPersonUrl(HEX, 'contact.atwig.xyz'), `https://post.atwig.xyz/#/person/${HEX}`);
  assert.equal(addLinkFor('npub1x', 'contact.atwig.xyz'), 'https://contact.atwig.xyz/#/add/npub1x');
  assert.equal(addLinkFor('npub1x', 'www.ncontacts.xyz'), 'https://www.ncontacts.xyz/#/add/npub1x');
});
