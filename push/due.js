// When is a notification due, and what does it say? Plain script, shared by
// three places: the Apps Script that sends the pushes (push/Code.js), the
// service worker on the phone that shows them (sw.js, importScripts), and the
// tests (test/due.test.mjs).
//
// status, as the phone reports it after every change:
//   { day: 'YYYY-MM-DD', today: 20, goal: 50, streakBefore: 4 }
//   streakBefore = days in a row up to the day before `day` with the goal met
// settings:
//   { remindOn: true, remind: '18:00', streakOn: true, streakAt: '21:00' }
// clock, in the phone's time zone:
//   { day: 'YYYY-MM-DD', yesterday: 'YYYY-MM-DD', minutes: 1083 }

var PUSH_WINDOW_MIN = 120; // a reminder missed by more than this is skipped

// Where things stand on clock.day, from a report that may be from an earlier day.
function pushupStanding(status, clock) {
  var goal = (status && status.goal) || 50;
  if (!status || !status.day) return { today: 0, goal: goal, streak: 0 };
  if (status.day === clock.day) {
    return { today: status.today || 0, goal: goal, streak: status.streakBefore || 0 };
  }
  if (status.day === clock.yesterday) {
    var met = (status.today || 0) >= goal;
    return { today: 0, goal: goal, streak: met ? (status.streakBefore || 0) + 1 : 0 };
  }
  return { today: 0, goal: goal, streak: 0 };
}

function pushupMinutes(hhmm) {
  var m = /^(\d{1,2}):(\d{2})$/.exec(hhmm || '');
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

// The kinds due now and not yet sent today: 'remind' and/or 'streak'.
// sent: { day: 'YYYY-MM-DD', kinds: ['remind'] }
function pushupDue(settings, status, sent, clock) {
  var s = pushupStanding(status, clock);
  if (s.today >= s.goal) return [];
  var done = sent && sent.day === clock.day ? sent.kinds || [] : [];
  var due = [];
  function inWindow(at) {
    var m = pushupMinutes(at);
    return m != null && clock.minutes >= m && clock.minutes < m + PUSH_WINDOW_MIN;
  }
  if (settings.remindOn && inWindow(settings.remind) && done.indexOf('remind') < 0) due.push('remind');
  if (settings.streakOn && s.streak >= 1 && inWindow(settings.streakAt) && done.indexOf('streak') < 0) due.push('streak');
  // both at once: the streak one says everything the reminder would
  if (due.length === 2) due = ['streak'];
  return due;
}

// The words on the phone. The push itself carries none (it is sent empty),
// so the phone picks the kind from its own numbers and the clock.
function pushupText(settings, status, clock) {
  var s = pushupStanding(status, clock);
  var left = s.goal - s.today;
  if (left <= 0) return 'Ziel erreicht: ' + s.today + ' von ' + s.goal + ' heute.';
  var streakAt = pushupMinutes(settings && settings.streakAt);
  var streakTime = settings && settings.streakOn && streakAt != null && clock.minutes >= streakAt;
  if (s.streak >= 1 && streakTime) {
    return 'Deine Serie von ' + s.streak + (s.streak === 1 ? ' Tag' : ' Tagen') +
      ' reißt heute. Noch ' + left + ' bis ' + s.goal + '.';
  }
  if (s.today === 0) return 'Heute noch keine. Dein Ziel: ' + s.goal + '.';
  return 'Heute ' + s.today + ' von ' + s.goal + '. Noch ' + left + '.';
}
