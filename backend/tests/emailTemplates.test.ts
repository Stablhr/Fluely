import {boardInvitationEmailTemplate} from '../api/templates/boardInvitationEmail';
import {boardInvitationResponseEmailTemplate} from '../api/templates/boardInvitationResponseEmail';
import {mentionEmailTemplate} from '../api/templates/mentionEmail';
import {resetPasswordEmailTemplate} from '../api/templates/resetPasswordEmail';
import {verificationCodeEmailTemplate} from '../api/templates/verificationCodeEmail';

// Names and board titles are typed by users; an email must never carry their markup as HTML.
const evil = '<a href="https://evil.test">Account locked</a>';

describe('email templates', () => {
  it.each([
    ['verification', () => verificationCodeEmailTemplate({code: '123456', expiresMinutes: 10, recipientName: evil})],
    ['password reset', () => resetPasswordEmailTemplate({code: '123456', expiresMinutes: 10, recipientName: evil})],
    [
      'invitation',
      () => boardInvitationEmailTemplate({recipientName: evil, inviterName: evil, boardName: evil, role: 'editor'})
    ],
    [
      'invitation response',
      () =>
        boardInvitationResponseEmailTemplate({recipientName: evil, inviteeName: evil, boardName: evil, decision: 'accepted'})
    ],
    [
      'mention',
      () =>
        mentionEmailTemplate({
          recipientName: evil,
          actorName: evil,
          boardName: evil,
          snippet: evil,
          boardUrl: 'https://app.test/b/1'
        })
    ]
  ])('escapes user text in the %s email', (_name, render) => {
    const email = render();
    expect(email.html).not.toContain('<a href="https://evil.test">');
    expect(email.html).toContain('&lt;a href=&quot;https://evil.test&quot;&gt;');
  });

  it('keeps the subject and plain text unescaped', () => {
    const email = boardInvitationEmailTemplate({inviterName: 'Tom & Jerry', boardName: 'Q1', role: 'viewer'});
    expect(email.subject).toContain('Tom & Jerry');
    expect(email.text).toContain('Tom & Jerry');
  });
});
