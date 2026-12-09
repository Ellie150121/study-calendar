(function () {
  'use strict';

  var $ = function (selector) { return document.querySelector(selector); };
  var signInButton = $('#signIn');
  var signOutButton = $('#signOut');
  var whoLabel = $('#who');
  var dateInput = $('#dateInput');
  var messageBox = $('#msg');
  var booksBox = $('#books');

  var auth = null;
  var db = null;
  var user = null;
  var unsubscribe = null;
  var books = [];
  var loaded = false;
  var firebaseReady = false;
  var test = null; // 지금 보는 시험 (없으면 null)

  // ---- 작은 도우미 함수 ----
  function kstToday() {
    var d = new Date(Date.now() + 9 * 3600 * 1000);
    return d.toISOString().slice(0, 10);
  }

  function showMessage(text) {
    messageBox.textContent = text || '';
    messageBox.hidden = !text;
  }

  function node(tag, className, text) {
    var element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  }

  // 뜻이 "1. 탈출, 도망, (2. 탈출하다)"처럼 길면 첫 번째 뜻만 짧게 보여줍니다.
  function shortMeaning(text) {
    var t = String(text || '').trim().replace(/^1\.\s*/, '');
    var cut = t.search(/\s*,?\s*\(2\./);
    if (cut >= 0) t = t.slice(0, cut);
    return t.replace(/,\s*$/, '').trim();
  }

  // 예문 속에서 단어가 실제로 쓰인 부분(targets)을 굵게 표시합니다.
  function fillExample(target, example, targets) {
    var text = String(example || '');
    var lower = text.toLowerCase();
    var ranges = [];
    var from = 0;
    (targets || []).forEach(function (piece) {
      var key = String(piece || '').toLowerCase();
      if (!key) return;
      var at = lower.indexOf(key, from);
      if (at < 0) at = lower.indexOf(key);
      if (at >= 0) {
        ranges.push([at, at + key.length]);
        from = at + key.length;
      }
    });
    ranges.sort(function (a, b) { return a[0] - b[0]; });
    var pos = 0;
    ranges.forEach(function (range) {
      if (range[0] < pos) return;
      if (range[0] > pos) target.appendChild(document.createTextNode(text.slice(pos, range[0])));
      target.appendChild(node('b', '', text.slice(range[0], range[1])));
      pos = range[1];
    });
    if (pos < text.length) target.appendChild(document.createTextNode(text.slice(pos)));
  }

  // ---- 시험 (영어 단어 → 뜻 고르기) ----
  function shuffle(list) {
    var a = list.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var k = Math.floor(Math.random() * (i + 1));
      var t = a[i]; a[i] = a[k]; a[k] = t;
    }
    return a;
  }

  // outdoor / outdoors 처럼 비슷한 단어는 보기에서 피합니다.
  function similarWords(a, b) {
    a = String(a).toLowerCase();
    b = String(b).toLowerCase();
    if (a === b || a.indexOf(b) >= 0 || b.indexOf(a) >= 0) return true;
    var n = 0;
    while (n < a.length && n < b.length && a[n] === b[n]) n++;
    return n >= 5;
  }

  function makeQuestions(book) {
    var mine = (book.words || []).filter(function (w) { return w.selected && shortMeaning(w.meaning); });
    var pool = [];
    books.forEach(function (b) {
      (b.words || []).forEach(function (w) { if (shortMeaning(w.meaning)) pool.push(w); });
    });
    return shuffle(mine).map(function (w) {
      var answer = shortMeaning(w.meaning);
      var others = shuffle(pool).filter(function (o) {
        return shortMeaning(o.meaning) !== answer && !similarWords(o.word, w.word);
      });
      var seen = {};
      seen[answer] = true;
      var picks = [];
      others.forEach(function (o) {
        var m = shortMeaning(o.meaning);
        if (picks.length < 3 && !seen[m]) { seen[m] = true; picks.push(m); }
      });
      return {
        word: w.word,
        answer: answer,
        options: shuffle(picks.concat([answer])),
        picked: null
      };
    });
  }

  function startTest(book) {
    var questions = makeQuestions(book);
    if (questions.length < 1) {
      showMessage('시험 볼 단어가 없어요. 단어를 체크해 주세요.');
      return;
    }
    if (questions.some(function (q) { return q.options.length < 4; })) {
      showMessage('보기를 만들 단어가 부족해요. 단어를 더 선택하거나 다른 책의 단어가 쌓일 때까지 기다려 주세요.');
      return;
    }
    showMessage('');
    test = { book: book, questions: questions, index: 0, done: false };
    render();
    window.scrollTo(0, 0);
  }

  function endTest() {
    test = null;
    render();
  }

  function renderTest() {
    var card = node('section', 'card');
    var total = test.questions.length;

    if (test.done) {
      var right = test.questions.filter(function (q) { return q.picked === q.answer; }).length;
      var wrong = test.questions.filter(function (q) { return q.picked !== q.answer; });
      card.appendChild(node('h2', 'book-title', test.book.title || test.book.id));
      card.appendChild(node('div', 'score', right + ' / ' + total));
      card.appendChild(node('p', 'qhint', right === total ? '모두 맞혔어요! 🎉' : '수고했어요! 틀린 단어를 다시 볼까요?'));
      if (wrong.length) {
        card.appendChild(node('p', 'count', '틀린 단어 ' + wrong.length + '개'));
        wrong.forEach(function (q) {
          var row = node('div', 'wrongrow');
          row.appendChild(node('div', 'en', q.word));
          row.appendChild(node('div', 'ko', q.answer));
          card.appendChild(row);
        });
        var again = node('button', 'next', '틀린 단어만 다시 풀기');
        again.type = 'button';
        again.addEventListener('click', function () {
          var redo = wrong.map(function (q) {
            return { word: q.word, answer: q.answer, options: shuffle(q.options), picked: null };
          });
          test = { book: test.book, questions: redo, index: 0, done: false };
          render();
          window.scrollTo(0, 0);
        });
        card.appendChild(again);
      }
      var back = node('button', 'next', '단어 목록으로');
      back.type = 'button';
      back.style.background = '#e5f1e9';
      back.style.color = '#398969';
      back.addEventListener('click', endTest);
      card.appendChild(back);
      booksBox.appendChild(card);
      return;
    }

    var q = test.questions[test.index];
    var head = node('div', 'qhead');
    head.appendChild(node('span', 'count', (test.index + 1) + ' / ' + total));
    var quit = node('button', 'link gray', '그만하기');
    quit.type = 'button';
    quit.addEventListener('click', endTest);
    head.appendChild(quit);
    card.appendChild(head);

    var bar = node('div', 'bar');
    var fill = document.createElement('i');
    fill.style.width = Math.round((test.index / total) * 100) + '%';
    bar.appendChild(fill);
    card.appendChild(bar);

    card.appendChild(node('div', 'qword', q.word));
    card.appendChild(node('div', 'qhint', '알맞은 뜻을 골라요'));

    q.options.forEach(function (option) {
      var button = node('button', 'choice', option);
      button.type = 'button';
      if (q.picked !== null) {
        button.disabled = true;
        if (option === q.answer) button.className += ' right';
        else if (option === q.picked) button.className += ' wrong';
      } else {
        button.addEventListener('click', function () {
          q.picked = option;
          render();
        });
      }
      card.appendChild(button);
    });

    if (q.picked !== null) {
      var last = test.index === total - 1;
      var next = node('button', 'next', last ? '결과 보기' : '다음 문제');
      next.type = 'button';
      next.addEventListener('click', function () {
        if (last) test.done = true; else test.index += 1;
        render();
        window.scrollTo(0, 0);
      });
      card.appendChild(next);
    }
    booksBox.appendChild(card);
  }

  // ---- 저장 ----
  function saveWords(book, newWords, previousWords) {
    var ref = db.collection('users').doc(user.uid).collection('vocabBooks').doc(book.id);
    return ref.update({ words: newWords }).catch(function (error) {
      console.error(error);
      book.words = previousWords;
      render();
      showMessage('저장하지 못했어요. 인터넷을 확인하고 다시 시도해 주세요.');
    });
  }

  function changeWords(book, changer) {
    var previous = book.words;
    var next = changer(previous);
    book.words = next;
    showMessage('');
    render();
    saveWords(book, next, previous);
  }

  // ---- 화면 그리기 ----
  function render() {
    booksBox.replaceChildren();

    if (!firebaseReady) return;
    if (!user) {
      booksBox.appendChild(node('p', 'muted', 'Google 로그인을 하면 단어가 보여요.'));
      return;
    }
    if (!loaded) {
      booksBox.appendChild(node('p', 'muted', '불러오는 중…'));
      return;
    }
    if (test) { renderTest(); return; }
    if (!books.length) {
      booksBox.appendChild(node('p', 'muted', '아직 저장된 단어가 없어요. 밤에 자동 수집이 끝나면 여기에 나와요.'));
      return;
    }

    var date = dateInput.value;
    var forDate = books.filter(function (book) { return (book.planDates || []).indexOf(date) >= 0; });
    var shown = forDate;
    if (!forDate.length) {
      shown = books.slice().sort(function (a, b) {
        var da = (a.planDates || []).slice().sort().pop() || '';
        var dbb = (b.planDates || []).slice().sort().pop() || '';
        return dbb.localeCompare(da);
      });
      booksBox.appendChild(node('p', 'muted', date.slice(5).replace('-', '/') + ' 학습계획 책의 단어는 아직 없어요. 저장된 책을 보여드려요.'));
    }

    shown.forEach(function (book) {
      var card = node('section', 'card');
      card.appendChild(node('h2', 'book-title', book.title || book.id));

      var head = node('div', 'row');
      var selectedCount = (book.words || []).filter(function (w) { return w.selected; }).length;
      head.appendChild(node('span', 'count grow', '시험 단어 ' + selectedCount + ' / ' + (book.words || []).length));
      var all = node('button', 'link', '전체 선택');
      all.type = 'button';
      all.addEventListener('click', function () {
        changeWords(book, function (words) { return words.map(function (w) { return Object.assign({}, w, { selected: true }); }); });
      });
      var none = node('button', 'link gray', '전체 해제');
      none.type = 'button';
      none.addEventListener('click', function () {
        changeWords(book, function (words) { return words.map(function (w) { return Object.assign({}, w, { selected: false }); }); });
      });
      var go = node('button', 'btn green start', '시험 보기');
      go.type = 'button';
      go.addEventListener('click', function () { startTest(book); });
      head.append(all, none, go);
      card.appendChild(head);
      card.appendChild(document.createElement('hr'));

      (book.words || []).forEach(function (word, index) {
        var line = node('label', 'word' + (word.selected ? '' : ' off'));
        var box = document.createElement('input');
        box.type = 'checkbox';
        box.checked = !!word.selected;
        box.addEventListener('change', function () {
          changeWords(book, function (words) {
            return words.map(function (w, i) { return i === index ? Object.assign({}, w, { selected: box.checked }) : w; });
          });
        });
        var body = node('div', 'grow');
        body.appendChild(node('div', 'en', word.word));
        body.appendChild(node('div', 'ko', shortMeaning(word.meaning)));
        var example = node('div', 'ex');
        fillExample(example, word.example, word.targets);
        body.appendChild(example);
        line.append(box, body);
        card.appendChild(line);
      });

      booksBox.appendChild(card);
    });
  }

  // ---- Firebase 연결 ----
  function startListening() {
    if (unsubscribe) { unsubscribe(); unsubscribe = null; }
    books = [];
    test = null;
    loaded = false;
    render();
    if (!user) return;
    unsubscribe = db.collection('users').doc(user.uid).collection('vocabBooks').onSnapshot(
      function (snapshot) {
        loaded = true;
        books = snapshot.docs.map(function (doc) {
          var data = doc.data();
          return { id: doc.id, title: data.title || '', planDates: data.planDates || [], words: data.words || [] };
        });
        showMessage('');
        render();
      },
      function (error) {
        console.error(error);
        loaded = true;
        books = [];
        if (error && error.code === 'permission-denied') {
          showMessage('단어를 읽을 권한이 없어요. Firebase 보안 규칙에서 vocabBooks를 허용해야 해요.');
        } else {
          showMessage('단어를 불러오지 못했어요. 인터넷을 확인해 주세요.');
        }
        render();
      }
    );
  }

  function setup() {
    dateInput.value = kstToday();
    dateInput.addEventListener('change', render);

    var config = window.FIREBASE_CONFIG;
    if (!config || !config.apiKey || !config.projectId || !window.firebase) {
      showMessage('Firebase 연결 설정을 불러오지 못했어요. 새로고침해 주세요.');
      return;
    }
    try {
      if (!firebase.apps.length) firebase.initializeApp(config);
      auth = firebase.auth();
      db = firebase.firestore();
      firebaseReady = true;
    } catch (error) {
      console.error(error);
      showMessage('Firebase 연결에 실패했어요.');
      return;
    }

    signInButton.addEventListener('click', function () {
      signInButton.disabled = true;
      var provider = new firebase.auth.GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      auth.signInWithPopup(provider).catch(function (error) {
        console.error(error);
        showMessage('로그인하지 못했어요. 팝업 차단을 풀고 다시 시도해 주세요.');
      }).then(function () { signInButton.disabled = false; });
    });
    signOutButton.addEventListener('click', function () { auth.signOut(); });

    auth.onAuthStateChanged(function (nextUser) {
      user = nextUser;
      signInButton.hidden = !!user;
      signOutButton.hidden = !user;
      whoLabel.textContent = user ? (user.email || 'Google 계정') + ' 로그인됨' : '';
      startListening();
    });
  }

  setup();
})();
