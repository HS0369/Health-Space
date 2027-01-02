/* Health Space: automatic replies to Google reviews.
   Put this in its OWN Apps Script project (not in the Health Space backend). Setup: README.md in this folder.
   4-5 star reviews : a polite reply is posted automatically.
   1-3 star reviews : nothing is posted; you get one email so a person can answer.
   Replies never say that the reviewer was a patient, and never mention tests or reports. */
const LIVE = false;                       // false = only emails you what it would post. Change to true when you are happy with it.
const MAX_PER_RUN = 5;
const REPLIES = [
  'Thank you {name} for your kind words and your rating. It means a lot to our team. - Health Space, Nashik',
  'Dear {name}, thank you for taking the time to share your feedback. We are grateful for your support. - Health Space, Nashik',
  'Thank you {name}! Your encouragement motivates our team to keep doing better every day. - Health Space, Nashik',
  'Many thanks {name} for the lovely review. We truly appreciate it. - Health Space, Nashik'
];
const STARS = {ONE: 1, TWO: 2, THREE: 3, FOUR: 4, FIVE: 5};

function call_(url, method, body) {
  const r = UrlFetchApp.fetch(url, {method: method || 'get', contentType: 'application/json', muteHttpExceptions: true,
    headers: {Authorization: 'Bearer ' + ScriptApp.getOAuthToken()}, payload: body ? JSON.stringify(body) : undefined});
  if (r.getResponseCode() >= 300) throw new Error('Google replied ' + r.getResponseCode() + ': ' + r.getContentText().slice(0, 300));
  return JSON.parse(r.getContentText() || '{}');
}
function findLocation() {                 // run once: finds your business and remembers it
  const found = [];
  (call_('https://mybusinessaccountmanagement.googleapis.com/v1/accounts').accounts || []).forEach(a =>
    (call_('https://mybusinessbusinessinformation.googleapis.com/v1/' + a.name + '/locations?readMask=name,title&pageSize=100').locations || [])
      .forEach(l => found.push({path: a.name + '/' + l.name, title: l.title})));
  found.forEach(f => Logger.log(f.title + '  ->  ' + f.path));
  if (found.length !== 1) throw new Error(found.length + ' businesses found. Copy the right path from the log into the Script property LOCATION.');
  PropertiesService.getScriptProperties().setProperty('LOCATION', found[0].path);
}
function replyToReviews() {
  const p = PropertiesService.getScriptProperties(), loc = p.getProperty('LOCATION');
  if (!loc) throw new Error('Run findLocation() first.');
  const lock = LockService.getScriptLock(); if (!lock.tryLock(5000)) return;
  try {
    const seen = JSON.parse(p.getProperty('SEEN') || '[]'), mail = []; let n = 0;
    const list = (call_('https://mybusiness.googleapis.com/v4/' + loc + '/reviews?pageSize=50&orderBy=updateTime%20desc').reviews || []).filter(r => !r.reviewReply);
    for (const r of list) {
      const stars = STARS[r.starRating] || 0, key = r.reviewId.slice(-16), who = (r.reviewer && !r.reviewer.isAnonymous && r.reviewer.displayName || '').split(' ')[0];
      if (!stars) continue;
      const text = REPLIES[n % REPLIES.length].replace(' {name}', who ? ' ' + who : ''), known = seen.indexOf(key) >= 0;
      if (stars <= 3 || !LIVE) {
        if (known || mail.length >= 20) continue;
        mail.push(stars + ' star review by ' + (who || 'a Google user') + ':\n' + (r.comment || '(no text)') + '\n' + (stars <= 3 ? '>> Please reply yourself on Google.' : '>> TEST, not posted. Reply would be: ' + text));
        n++; seen.push(key); continue;
      }
      if (n >= MAX_PER_RUN) break;
      call_('https://mybusiness.googleapis.com/v4/' + loc + '/reviews/' + r.reviewId + '/reply', 'put', {comment: text}); n++;
    }
    if (mail.length) MailApp.sendEmail(Session.getEffectiveUser().getEmail(), 'Health Space: ' + mail.length + ' Google review(s) to check', mail.join('\n\n'));
    p.setProperty('SEEN', JSON.stringify(seen.slice(-300)));
  } finally { lock.releaseLock(); }
}
function startAutoReply() {               // run once: checks for new reviews every hour
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'replyToReviews').forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('replyToReviews').timeBased().everyHours(1).create();
}
