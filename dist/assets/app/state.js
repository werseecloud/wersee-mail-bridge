const storedTheme = localStorage.getItem('wersee-mail-theme');
export const initialState = {
    session: null,
    ready: false,
    view: 'inbox',
    meta: { folders: [], labels: [], identities: [] },
    messages: [],
    outbound: [],
    selected: null,
    accounts: [],
    automations: [],
    summaries: [],
    status: {},
    loading: false,
    query: '',
    unreadOnly: false,
    theme: storedTheme === 'dark' ? 'dark' : 'light',
    realtimeStatus: 'connecting',
    modal: { name: null },
    recoveryMode: new URLSearchParams(window.location.search).has('reset'),
};
//# sourceMappingURL=state.js.map