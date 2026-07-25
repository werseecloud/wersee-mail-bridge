# Wersee Mail component architecture

Wersee Mail v4 is a custom TypeScript application compiled to a static `dist/` directory. The browser shell contains only the application mount point. Every visible screen, modal, layout region, mail element, notification and interaction is implemented as an isolated custom component.

## Runtime structure

```text
src/
├── app/
│   ├── WerseeMailApp.ts       # application root and event wiring
│   ├── controller.ts          # UI orchestration and API actions
│   ├── realtime.ts            # owner-filtered Supabase Realtime channels
│   └── state.ts               # initial application state
├── components/
│   ├── landing/               # landing-page building blocks
│   ├── layout/                # rail, folder navigation and app shell
│   ├── mail/                  # mail list, rows, reader and insight panel
│   └── ui/                    # toast, popup, menu, skeleton and status UI
├── core/                      # base component, store, events and helpers
├── generated/                 # generated Supabase database types
├── modals/                    # one TypeScript file per modal
├── screens/                   # one TypeScript file per application screen
├── services/                  # Supabase Auth, API, Storage and upload client
├── styles/                    # tokens plus scoped layout/component/screen CSS
├── types/                     # shared domain contracts
└── main.ts                    # component registration and bootstrap only
```

## Screens

Each route has its own component file:

- `LandingScreen`
- `InboxScreen`
- `PriorityScreen`
- `SupportScreen`
- `FinanceScreen`
- `CreatorsScreen`
- `SecurityScreen`
- `ArchiveScreen`
- `TrashScreen`
- `SentScreen`
- `DraftsScreen`
- `AutomationsScreen`
- `SummariesScreen`
- `AccountsScreen`
- `SettingsScreen`

Shared smart-folder and outbound behaviour lives in base screen components rather than being copied across screens.

## Realtime behaviour

`MailRealtime` opens separate owner-filtered Supabase channels for:

- incoming mail;
- outbound status;
- AI jobs;
- automation runs;
- summary runs.

Incoming inserts create a custom animated Wersee Mail popup. Popups contain sender, subject, preview and direct Open/Dismiss actions. When browser permission is granted, the same event can also create an operating-system notification. A custom Web Audio tone is used instead of a bundled browser sound.

Realtime refreshes are debounced to prevent repeated full mailbox reloads when several related rows change during one delivery operation.

## Interaction model

The interface does not expose native browser dialogs or unstyled controls. Forms, selects, switches, file pickers, modals, context menus, loading states, empty states and notifications use Wersee components and CSS tokens.

Supported desktop interactions include:

- right-click mail actions;
- `C` to compose;
- `R` to reply;
- `Shift+R` to reply all;
- `E` to archive;
- `J` and `K` to move through messages;
- `Escape` to close transient UI.

## Security boundaries

The static client receives only the Supabase project URL and publishable key. It never receives provider client secrets, refresh tokens, service-role keys, SMTP passwords or Vault secrets.

Every data request is protected by Supabase Auth and owner-aware RLS. Realtime subscriptions repeat the owner filter at channel level. Message HTML is not inserted into the document as executable markup; the reader displays inert, escaped content.

## Build

```bash
npm install --no-save typescript@5.9.2
npm run build:frontend
```

The build generates:

```text
dist/
├── assets/                    # compiled component modules and icons
├── styles/                    # modular production CSS
├── config.js                  # public Supabase runtime configuration
└── index.html                 # static app mount shell
```

Render should publish `dist/` and rewrite `/*` to `/index.html`.
