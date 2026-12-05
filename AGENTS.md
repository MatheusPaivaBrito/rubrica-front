# Rúbrica frontend

The canonical environment orchestration lives in the sibling `rubrica-back` repository.

- `make dev` and `make dev-docker` run this Angular application bare metal with hot reload.
- Staging and production build the frontend in Docker through their respective backend Make targets.
- Do not introduce a frontend-only `.env.production` workflow or production secrets.
- Keep `proxy.conf.json` aligned with the bare-metal Core/Auth ports documented by the backend.
- Run `npm run lint`, `npm test -- --watch=false` and the relevant build/E2E checks before delivery.
- Never require rebuilding a frontend container for the normal development loop.

## Shared UI

Check the existing components under `src/app/components/` and their page usages before designing or editing a control. Reuse the shared component when it fits. Extend the shared component for behavior that belongs across screens. Use localized labels and accessible names.

| Use | Shared implementation |
| --- | --- |
| Styled dropdowns, including public forms | `app-rubrica-select` in `rubrica-select.component.ts`. Set `ariaLabel` and use `fitViewport` where space is constrained. |
| Dropdown placement within the viewport | `appViewportDropdown` in `viewport-dropdown.directive.ts`. `app-rubrica-select` already integrates it. |
| File upload and removal for PDFs and logos | `app-file-dropzone` in `file-dropzone.component.ts`. See the dashboard upload and workspace visual identity page. |
| Calendar and date/time filtering | `app-date-filter` in `date-filter.component.ts`. Use `includeTime` when the task needs hours and minutes. |
| Color selection | `app-rubrica-color-picker` in `rubrica-color-picker.component.ts`. See the dashboard stamp editor. |
| Language selection and workspace navigation | `app-language-picker` and `app-workspace-sidebar`. |
| PDF preview and stamp placement | `app-pdf-stamp-viewer` in `pdf-stamp-viewer.component.ts`. See the dashboard and signing page. |
| Password input, verification codes and anti-abuse widget | `app-password-field`, `app-one-time-code` and `app-turnstile-widget`. |
| Billing add-ons, invoices and branches | `app-billing-capacity`, `app-billing-payments` and `app-billing-branches`. |

Dialogs share `src/modal.css`, imported by `src/styles.css`. Follow the existing markup in the dashboard or Team page with `.modal-backdrop`, `.app-modal`, `.modal-header`, `.modal-body` and `.modal-footer`. Use `.modal-scroll-body` for tall dialogs that need to scroll inside the body. Keep the dialog label, keyboard behavior and focus handling accessible. Use `FeedbackService` for standard feedback messages.
