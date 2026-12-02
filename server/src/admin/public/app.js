/* eslint-env browser */
// TaleTrade admin dashboard. Everything readers wrote is inserted as text, never as HTML.
(() => {
  const SESSION_KEY = 'taletrade-admin-session';
  const REASONS = {
    spam: 'Spam',
    scam: 'Scam or fraud',
    harassment: 'Harassment',
    inappropriate: 'Inappropriate content',
    other: 'Something else',
  };
  const SPOT_TYPES = ['mall', 'library', 'bookstore', 'cafe', 'campus', 'other'];
  const ACTIONS = {
    view_conversation: 'Opened a reported conversation',
    action_report: 'Closed a report: action taken',
    dismiss_report: 'Dismissed a report',
    reopen_report: 'Reopened a report',
    suspend_user: 'Suspended an account',
    unsuspend_user: 'Restored an account',
    remove_listing: 'Removed a listing',
    approve_spot: 'Approved a meetup spot',
    decline_spot: 'Declined a meetup spot',
  };

  const $ = id => document.getElementById(id);
  let session = JSON.parse(sessionStorage.getItem(SESSION_KEY) || 'null');
  let renderId = 0;

  // ------------------------------------------------------------------ DOM helpers
  const el = (tag, props = {}, ...children) => {
    const node = document.createElement(tag);
    Object.entries(props).forEach(([key, value]) => {
      if (value === undefined || value === null || value === false) return;
      if (key === 'class') node.className = value;
      else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
      else node.setAttribute(key, value === true ? '' : value);
    });
    node.append(...children.flat().filter(c => c !== null && c !== undefined && c !== false));
    return node;
  };
  const card = (title, ...children) => el('section', { class: 'card' }, title ? el('h2', {}, title) : null, ...children);
  const badge = (text, kind) => el('span', { class: `badge ${kind || text}` }, text);
  const when = ms => (ms ? new Date(ms).toLocaleString() : '—');
  const muted = text => el('p', { class: 'muted' }, text);

  const table = (headings, rows, empty) =>
    rows.length === 0
      ? muted(empty)
      : el(
          'div',
          { class: 'scroll' },
          el(
            'table',
            {},
            el('thead', {}, el('tr', {}, headings.map(h => el('th', {}, h)))),
            el('tbody', {}, rows.map(cells => el('tr', {}, cells.map(c => el('td', {}, c))))),
          ),
        );

  /** One status per account, the most restrictive first. */
  const statusOf = person =>
    person.deleted ? 'deleted' : person.suspended ? 'suspended' : person.inactive ? 'inactive' : 'active';
  const nameOf = person => (person ? person.username || person.email || person.id : 'Unknown');
  const userLink = person =>
    person
      ? el(
          'span',
          {},
          el('a', { href: `#/users/${encodeURIComponent(person.id)}` }, nameOf(person)),
          person.deleted ? ' ' : null,
          person.deleted ? badge('deleted') : null,
          person.suspended || person.inactive ? ' ' : null,
          person.suspended || person.inactive ? badge(statusOf(person)) : null,
        )
      : 'Unknown';

  // ------------------------------------------------------------------ session and API
  const saveSession = next => {
    session = next;
    if (next) sessionStorage.setItem(SESSION_KEY, JSON.stringify(next));
    else sessionStorage.removeItem(SESSION_KEY);
  };

  const signIn = async (email, password) => {
    const response = await fetch('/v1/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error((body.error && body.error.message) || `Sign-in failed (${response.status}).`);
    saveSession({ token: body.token });
  };

  const api = async (path, body, method = body ? 'POST' : 'GET') => {
    if (!session) throw new Error('Signed out.');
    const response = await fetch(`/v1/admin${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${session.token}`,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (response.status === 204) return null;
    const payload = await response.json().catch(() => ({}));
    if (response.status === 401) showLogin('Your session ended. Sign in again.');
    if (!response.ok) throw new Error((payload.error && payload.error.message) || `Request failed (${response.status}).`);
    return payload;
  };

  // ------------------------------------------------------------------ actions
  /** Asks for the reason, sends the change, then redraws. */
  const act = ({ title, body, confirm, path, data = {}, danger }) => {
    const dialog = $('action');
    const form = $('action-form');
    $('action-title').textContent = title;
    $('action-body').textContent = body;
    $('action-note').value = '';
    $('action-error').textContent = '';
    const button = $('action-confirm');
    button.textContent = confirm;
    button.className = danger ? 'danger' : 'primary';
    button.disabled = false;
    form.onsubmit = async event => {
      event.preventDefault();
      const note = $('action-note').value.trim();
      if (!note) {
        $('action-error').textContent = 'Write a reason first.';
        return;
      }
      button.disabled = true;
      try {
        await api(path, { ...data, note });
        dialog.close();
        render();
      } catch (error) {
        $('action-error').textContent = error.message;
        button.disabled = false;
      }
    };
    dialog.showModal();
  };

  const accountButton = person => {
    if (person.deleted) return null;
    const id = encodeURIComponent(person.id);
    return person.suspended
      ? el('button', {
          type: 'button',
          onclick: () =>
            act({
              title: `Restore ${nameOf(person)}?`,
              body: 'They can sign in again. Their hidden listings stay hidden until they turn them back on.',
              confirm: 'Restore account',
              path: `/users/${id}/unsuspend`,
            }),
        }, 'Restore account')
      : el('button', {
          type: 'button',
          class: 'danger',
          onclick: () =>
            act({
              title: `Suspend ${nameOf(person)}?`,
              body: 'They are signed out, cannot sign in or send messages, and their listings are hidden.',
              confirm: 'Suspend account',
              danger: true,
              path: `/users/${id}/suspend`,
            }),
        }, 'Suspend account');
  };

  const profile = person =>
    el(
      'div',
      {},
      el(
        'dl',
        {},
        [
          ['Name', userLink(person)],
          ['Email', person.email || '—'],
          ['User ID', person.id],
          ['Joined', when(person.createdAt)],
          ['Last sign-in', when(person.lastSignInAt)],
          ['Last active', when(person.lastActiveAt)],
          ['Bio', person.bio || '—'],
          ['Contact link', person.socialLink || '—'],
          ['Account', badge(statusOf(person))],
          person.suspension ? ['Suspended', `${when(person.suspension.at)} — ${person.suspension.reason}`] : null,
        ]
          .filter(Boolean)
          .flatMap(([term, value]) => [el('dt', {}, term), el('dd', {}, value)]),
      ),
      accountButton(person),
    );

  const reportTable = (reports, empty) =>
    table(
      ['Filed', 'Reason', 'Reporter', 'Reported', 'Status', ''],
      reports.map(r => [
        when(r.createdAt),
        REASONS[r.reason] || r.reason,
        userLink(r.reporter),
        el(
          'span',
          {},
          userLink(r.reported),
          r.reportsAgainstReported > 1 ? ` (${r.reportsAgainstReported} reports)` : '',
        ),
        badge(r.status),
        el('a', { href: `#/reports/${encodeURIComponent(r.id)}` }, 'Review'),
      ]),
      empty,
    );

  const listingTable = (listings, withOwner) =>
    table(
      ['Book', ...(withOwner ? ['Owner'] : []), 'Status', 'Note', 'Updated', ''],
      listings.map(l => [
        el('span', {}, el('b', {}, l.title), el('br'), el('span', { class: 'muted' }, l.author || '')),
        ...(withOwner ? [userLink(l.owner)] : []),
        el(
          'span',
          {},
          badge(l.status),
          withOwner && l.owner && l.owner.inactive ? el('span', { class: 'muted' }, ' Hidden: owner inactive') : null,
        ),
        l.note || '—',
        when(l.updatedAt),
        el('button', {
          type: 'button',
          class: 'danger',
          onclick: () =>
            act({
              title: `Remove “${l.title}”?`,
              body: 'The post leaves the Feed permanently. The book stays in the owner’s library.',
              confirm: 'Remove listing',
              danger: true,
              path: `/listings/${encodeURIComponent(l.id)}/remove`,
            }),
        }, 'Remove'),
      ]),
      'No listings.',
    );

  const actionTable = (actions, withPeople) =>
    table(
      ['When', 'Action', ...(withPeople ? ['Admin', 'About'] : []), 'Reason'],
      actions.map(a => [
        when(a.createdAt),
        ACTIONS[a.action] || a.action,
        ...(withPeople ? [a.adminId, el('span', {}, a.targets.flatMap((p, i) => [i ? ', ' : '', userLink(p)]))] : []),
        a.note || '—',
      ]),
      'No admin actions yet.',
    );

  // ------------------------------------------------------------------ views
  const views = {
    async overview() {
      const data = await api('/overview');
      const stat = (value, label, href) =>
        el('a', { class: 'card stat', href }, el('b', {}, String(value)), el('span', {}, label));
      const reasons = Object.entries(data.reports.openByReason);
      return [
        el('h1', {}, 'Overview'),
        el(
          'div',
          { class: 'stats' },
          stat(data.reports.open, 'Open reports', '#/reports'),
          stat(data.pendingSuggestions, 'Spot suggestions to review', '#/suggestions'),
          stat(data.suspended, 'Suspended accounts', '#/users'),
          stat(data.users, 'Users', '#/users'),
          stat(data.inactive, 'Inactive accounts', '#/users?status=inactive'),
          stat(data.listings, 'Listings', '#/listings'),
          stat(data.chats, 'Conversations', '#/activity'),
          stat(data.blocks, 'Blocks between users', '#/blocks'),
        ),
        card(
          'Needs attention',
          data.reports.open
            ? el('p', {}, `The oldest open report was filed ${when(data.oldestOpenReportAt)}.`)
            : muted('No open reports.'),
          reasons.length ? table(['Reason', 'Open'], reasons.map(([r, n]) => [REASONS[r] || r, String(n)]), '') : null,
        ),
      ];
    },

    async reports(id, query) {
      if (id) return reportDetail(id);
      const status = query.get('status') || 'open';
      const { items } = await api(`/reports?status=${encodeURIComponent(status)}`);
      const filter = el(
        'div',
        { class: 'row' },
        ['open', 'actioned', 'dismissed', 'all'].map(s =>
          el('button', {
            type: 'button',
            class: s === status ? 'primary' : '',
            'aria-pressed': String(s === status),
            onclick: () => (location.hash = `#/reports?status=${s}`),
          }, s[0].toUpperCase() + s.slice(1)),
        ),
      );
      return [el('h1', {}, 'Reports'), filter, card(null, reportTable(items, `No ${status === 'all' ? '' : status} reports.`))];
    },

    async users(id, query) {
      if (id) return userDetail(id);
      const { items, inactiveAfterDays } = await api('/users');
      const status = query.get('status') || 'all';
      const matching = items.filter(u => status === 'all' || statusOf(u) === status);
      const body = el('div');
      const draw = term => {
        const q = term.trim().toLowerCase();
        const rows = matching.filter(u => !q || [u.username, u.email, u.id].some(v => (v || '').toLowerCase().includes(q)));
        body.replaceChildren(
          table(
            ['User', 'Email', 'Open reports', 'All reports', 'Blocked by', 'Last active', 'Account'],
            rows.map(u => [
              userLink(u),
              u.email || '—',
              String(u.openReportCount),
              String(u.reportCount),
              String(u.blockedByCount),
              when(u.lastActiveAt),
              badge(statusOf(u)),
            ]),
            'No users match.',
          ),
        );
      };
      draw('');
      return [
        el('h1', {}, `Users (${matching.length})`),
        el(
          'div',
          { class: 'row' },
          ['all', 'active', 'inactive', 'suspended'].map(s =>
            el('button', {
              type: 'button',
              class: s === status ? 'primary' : '',
              'aria-pressed': String(s === status),
              onclick: () => (location.hash = `#/users?status=${s}`),
            }, s[0].toUpperCase() + s.slice(1)),
          ),
        ),
        muted(`Inactive means no use for ${inactiveAfterDays} days. Their listings are hidden from other readers until they return. No account is deleted.`),
        el('input', {
          type: 'search',
          placeholder: 'Search by name, email or ID',
          'aria-label': 'Search users',
          oninput: e => draw(e.target.value),
        }),
        card(null, body),
      ];
    },

    async listings() {
      const { items } = await api('/listings');
      return [el('h1', {}, `Listings (${items.length})`), card(null, listingTable(items, true))];
    },

    async suggestions(id, query) {
      if (id) return suggestionDetail(id);
      const status = query.get('status') || 'pending';
      const { items } = await api(`/suggestions?status=${encodeURIComponent(status)}`);
      const filter = el(
        'div',
        { class: 'row' },
        ['pending', 'approved', 'declined', 'all'].map(s =>
          el('button', {
            type: 'button',
            class: s === status ? 'primary' : '',
            'aria-pressed': String(s === status),
            onclick: () => (location.hash = `#/suggestions?status=${s}`),
          }, s[0].toUpperCase() + s.slice(1)),
        ),
      );
      return [
        el('h1', {}, 'Meetup spot suggestions'),
        filter,
        card(
          null,
          table(
            ['Sent', 'Place', 'Type', 'City', 'Suggested by', 'Status', ''],
            items.map(s => [
              when(s.createdAt),
              s.name,
              s.type,
              s.city,
              userLink(s.suggestedBy),
              badge(s.status),
              el('a', { href: `#/suggestions/${encodeURIComponent(s.id)}` }, 'Review'),
            ]),
            `No ${status === 'all' ? '' : status} suggestions.`,
          ),
        ),
      ];
    },

    async blocks() {
      const data = await api('/blocks');
      return [
        el('h1', {}, 'Blocks'),
        muted('Readers block each other themselves; this is for spotting patterns. To restrict someone for everyone, suspend the account.'),
        card(
          'Most blocked',
          table(
            ['User', 'Blocked by', 'Reports', ''],
            data.mostBlocked.map(m => [userLink(m.person), String(m.blockedByCount), String(m.reportCount), accountButton(m.person) || '—']),
            'Nobody is blocked.',
          ),
        ),
        card(
          'All blocks',
          table(
            ['When', 'Blocker', 'Blocked'],
            data.items.map(b => [when(b.at), userLink(b.blocker), userLink(b.blocked)]),
            'No blocks yet.',
          ),
        ),
      ];
    },

    async activity() {
      const { items } = await api('/activity');
      return [el('h1', {}, 'Activity log'), card(null, actionTable(items, true))];
    },
  };

  const reportDetail = async id => {
    const data = await api(`/reports/${encodeURIComponent(id)}`);
    const { report, reporter, reported, history } = data;
    const path = `/reports/${encodeURIComponent(id)}`;
    const decide = (title, text, confirm, extra, danger) =>
      el('button', {
        type: 'button',
        class: danger ? 'danger' : '',
        onclick: () => act({ title, body: text, confirm, danger, path: `${path}/resolve`, data: extra }),
      }, confirm);

    const decision =
      report.status === 'open'
        ? el(
            'div',
            { class: 'row' },
            decide('Dismiss this report?', 'No action is taken against anyone.', 'Dismiss', { outcome: 'dismissed' }),
            decide('Mark as handled?', 'Use this when you acted without suspending, for example by removing a listing.', 'Mark actioned', { outcome: 'actioned' }),
            reported.deleted || reported.suspended
              ? null
              : decide(
                  `Suspend ${nameOf(reported)} and close?`,
                  'They are signed out, cannot sign in or send messages, and their listings are hidden.',
                  'Suspend and close',
                  { outcome: 'actioned', suspend: true },
                  true,
                ),
          )
        : el(
            'div',
            {},
            el('p', {}, `${when(report.resolution && report.resolution.at)} — ${(report.resolution && report.resolution.note) || ''}`),
            el('button', {
              type: 'button',
              onclick: () => act({ title: 'Reopen this report?', body: 'It returns to the open queue. Suspensions stay in place.', confirm: 'Reopen', path: `${path}/reopen` }),
            }, 'Reopen'),
          );

    const blockText = [
      history.reporterBlockedReported ? 'The reporter has blocked the reported user.' : 'The reporter has not blocked them.',
      history.reportedBlockedReporter ? 'The reported user has blocked the reporter.' : null,
    ].filter(Boolean).join(' ');

    const chat = data.messages.length
      ? el(
          'div',
          { class: 'chat' },
          data.messages.map(m =>
            el(
              'div',
              { class: `message ${m.senderId === reported.id ? 'reported' : ''}` },
              m.text,
              el('small', {}, `${nameOf(m.senderId === reported.id ? reported : reporter)} · ${when(m.sentAt)}`),
            ),
          ),
        )
      : muted('These two have no messages (or the conversation was deleted).');

    return [
      el('p', {}, el('a', { href: '#/reports' }, '← All reports')),
      el('h1', {}, `${REASONS[report.reason] || report.reason} report`),
      card(
        'The report',
        el('p', {}, badge(report.status), ` Filed ${when(report.createdAt)}`),
        report.details ? el('p', { class: 'quote' }, report.details) : muted('The reporter added no details.'),
        el('p', {}, blockText),
        decision,
      ),
      el(
        'div',
        { class: 'grid' },
        card('Reported user', profile(reported), el('p', {}, `Blocked by ${history.blockedByCount} user(s).`)),
        card('Reporter', profile(reporter), el('p', {}, `Has filed ${history.reportsMadeByReporter} report(s) in total.`)),
      ),
      card(
        'Conversation',
        muted(`Latest ${data.messageLimit} messages, oldest first. The reported user’s messages are on the right. Opening this page is logged.`),
        chat,
      ),
      card('Other reports against this user', reportTable(history.reportsAgainstReported, 'None.')),
      card('Reports this user has filed', reportTable(history.reportsMadeByReported, 'None.')),
      card('Their listings', listingTable(data.listings, false)),
      card('Earlier admin actions on this user', actionTable(history.actions, false)),
    ];
  };

  const suggestionDetail = async id => {
    const { suggestion: s, nearby } = await api(`/suggestions/${encodeURIComponent(id)}`);
    const path = `/suggestions/${encodeURIComponent(id)}`;
    const pending = s.status === 'pending';

    const inputs = {};
    const field = (key, label, attrs = {}) => {
      inputs[key] = el('input', { value: s[key] === undefined ? '' : String(s[key]), disabled: !pending, ...attrs });
      return el('label', {}, label, inputs[key]);
    };
    const type = el(
      'select',
      { disabled: !pending },
      SPOT_TYPES.map(t => el('option', { value: t, selected: t === s.type }, t)),
    );
    const form = el(
      'div',
      {},
      field('name', 'Name', { maxlength: '60' }),
      el('label', {}, 'Type', type),
      field('city', 'City', { maxlength: '60' }),
      field('address', 'Address', { maxlength: '120' }),
      field('openHours', 'Opening hours', { maxlength: '80' }),
      pending ? field('safetyNote', 'Safety note (optional, shown to readers)', { maxlength: '280' }) : null,
      el('div', { class: 'grid' }, field('lat', 'Latitude', { inputmode: 'decimal' }), field('lng', 'Longitude', { inputmode: 'decimal' })),
    );
    // What the admin sees in the boxes is what gets added.
    const place = () => ({
      ...Object.fromEntries(Object.entries(inputs).map(([key, input]) => [key, input.value])),
      type: type.value,
      lat: Number(inputs.lat.value || NaN),
      lng: Number(inputs.lng.value || NaN),
    });

    const decision = pending
      ? el(
          'div',
          { class: 'row' },
          el('button', {
            type: 'button',
            class: 'primary',
            onclick: () => act({
              title: `Approve “${inputs.name.value}”?`,
              body: 'It becomes a meetup spot that every reader can choose. The reader who suggested it sees your reason.',
              confirm: 'Approve spot',
              path: `${path}/approve`,
              data: { place: place() },
            }),
          }, 'Approve'),
          el('button', {
            type: 'button',
            class: 'danger',
            onclick: () => act({
              title: `Decline “${s.name}”?`,
              body: 'Nothing is added. The reader who suggested it sees your reason.',
              confirm: 'Decline suggestion',
              danger: true,
              path: `${path}/decline`,
            }),
          }, 'Decline'),
        )
      : el('p', {}, `${when(s.review && s.review.at)} — ${(s.review && s.review.note) || ''}`);

    const map = `https://www.openstreetmap.org/?mlat=${encodeURIComponent(s.lat)}&mlon=${encodeURIComponent(s.lng)}#map=18/${encodeURIComponent(s.lat)}/${encodeURIComponent(s.lng)}`;

    return [
      el('p', {}, el('a', { href: '#/suggestions' }, '← All suggestions')),
      el('h1', {}, s.name),
      card(
        'The suggestion',
        el('p', {}, badge(s.status), ` Sent ${when(s.createdAt)} by `, userLink(s.suggestedBy)),
        s.note ? el('p', { class: 'quote' }, s.note) : muted('No reason given.'),
        el('p', {}, el('a', { href: map, target: '_blank', rel: 'noopener noreferrer' }, 'Check the location on OpenStreetMap')),
      ),
      card(
        'Spots within 200 m',
        table(
          ['Name', 'City', 'Distance'],
          nearby.map(n => [n.name, n.city || '—', `${Math.round(n.distanceKm * 1000)} m`]),
          'None. This does not look like a duplicate.',
        ),
      ),
      card('Details', pending ? muted('Correct anything before approving. Check that it is a safe, public place.') : null, form, decision),
    ];
  };

  const userDetail = async id => {
    const data = await api(`/users/${encodeURIComponent(id)}`);
    const blockTable = (rows, empty) => table(['User', 'Since'], rows.map(b => [userLink(b.person), when(b.at)]), empty);
    return [
      el('p', {}, el('a', { href: '#/users' }, '← All users')),
      el('h1', {}, nameOf(data.user)),
      card('Profile', profile(data.user)),
      card('Reports against this user', reportTable(data.reportsAgainst, 'None.')),
      card('Reports this user has filed', reportTable(data.reportsMade, 'None.')),
      el(
        'div',
        { class: 'grid' },
        card('Blocked by', blockTable(data.blockedBy, 'Nobody.')),
        card('Has blocked', blockTable(data.blocked, 'Nobody.')),
      ),
      card('Listings', listingTable(data.listings, false)),
      card('Admin actions', actionTable(data.actions, false)),
    ];
  };

  // ------------------------------------------------------------------ routing
  const render = async () => {
    if (!session) return;
    const id = ++renderId;
    const [route, search = ''] = location.hash.replace(/^#\//, '').split('?');
    const [name, param] = route.split('/');
    const view = Object.prototype.hasOwnProperty.call(views, name) ? name : 'overview';
    document.querySelectorAll('#nav a').forEach(a => {
      if (a.getAttribute('href') === `#/${view}`) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
    $('view').replaceChildren(muted('Loading…'));
    try {
      const nodes = await views[view](param ? decodeURIComponent(param) : undefined, new URLSearchParams(search));
      // A newer navigation wins over a slow earlier one.
      if (id === renderId) $('view').replaceChildren(...nodes);
    } catch (error) {
      if (id === renderId) {
        $('view').replaceChildren(card('Could not load this page', el('p', { class: 'error' }, error.message)));
      }
    }
  };

  const showLogin = (message = '') => {
    saveSession(null);
    renderId += 1;
    if ($('action').open) $('action').close();
    $('view').replaceChildren();
    $('app').hidden = true;
    $('login').hidden = false;
    $('login-error').textContent = message;
  };

  const showApp = async () => {
    // Confirms the session is still valid before showing anything.
    await api('/me');
    $('login').hidden = true;
    $('app').hidden = false;
    render();
  };

  const setPasswordVisible = visible => {
    const toggle = $('toggle-password');
    $('password').type = visible ? 'text' : 'password';
    toggle.textContent = visible ? 'Hide' : 'Show';
    toggle.setAttribute('aria-label', visible ? 'Hide password' : 'Show password');
    toggle.setAttribute('aria-pressed', String(visible));
  };
  $('toggle-password').addEventListener('click', () => setPasswordVisible($('password').type === 'password'));

  $('login-form').addEventListener('submit', async event => {
    event.preventDefault();
    const button = event.target.querySelector('button');
    button.disabled = true;
    $('login-error').textContent = '';
    try {
      await signIn($('email').value.trim(), $('password').value);
      $('password').value = '';
      setPasswordVisible(false);
      await showApp();
    } catch (error) {
      showLogin(error.message);
    } finally {
      button.disabled = false;
    }
  });
  $('logout').addEventListener('click', async () => {
    await api('/logout', undefined, 'POST').catch(() => {});
    showLogin();
  });
  $('refresh').addEventListener('click', render);
  $('action-cancel').addEventListener('click', () => $('action').close());
  window.addEventListener('hashchange', render);

  if (session) showApp().catch(error => showLogin(error.message));
  else showLogin();
})();
