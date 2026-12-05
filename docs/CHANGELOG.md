## 0.3.137
- Serve built assets, public images, robots, and static text files directly through Cloudflare Assets; cache fingerprinted bundles immutably, keep SSR HTML/private JSON non-cacheable by default, and retain Worker-first application/API routing.
- Allow authenticated Telegram users to save their own manga reading progress and ratings; retain same-origin protection, session-derived identity, atomic upserts, and rate limiting.
- Cache manga chapter and page manifests per Worker isolate, coalesce concurrent provider requests, and use bounded stale fallback during temporary provider failures.
- Route public manga catalogue reads through the private R2 Reader, with a bounded isolate cache and coordinator fallback; allow short browser caching only for the public catalogue response and return related manga in the detail payload to remove duplicate reads.
- Back off comment polling during quiet discussions, stop polling while tabs are hidden, and catch up when users return; add a composite D1 index for incremental cross-thread polling.
- Render manga detail data and SEO metadata from one server-side loader, remove duplicate client catalogue/detail reads, and include public manga URLs in the workers.dev sitemap.

## 0.3.136
- Add a dedicated anime detail-page Related shelf using Shikimori's explicit anime relationship labels and IDs; only entries already present in the Yubera catalogue are shown.
- Cache normalized Shikimori relations for six hours and match them to the catalogue by exact Shikimori IDs, excluding manga/ranobe, current titles, duplicates, and titles absent from the catalogue.
- Restyle Related and Similar detail-page cards with poster-overlay titles, top-left scores, top-right age ratings, and aligned relationship labels beneath posters; no title scrim is added.

## 0.3.135
- Prevent personal-section loader payloads from replacing the retained full anime catalogue during navigation.
- Keep catalogue loading pending until a full catalogue snapshot is available; show a retained snapshot immediately when present.
- Remove the global route-enter opacity/translate animation that caused a brief visual flash on pathname changes.
- Hide the large poster glyph placeholder whenever a real poster URL exists, avoiding a distracting glyph-to-poster swap while lazy images decode.

## 0.3.134
- Defer profile avatar frames, XP level emblems, and support-status badges with native lazy loading.
- Decode decorative profile artwork asynchronously and mark it low priority so manga covers, reader pages, and other primary content keep network priority.

## 0.3.133
- Fix Kitsu image host validation for current `media.kitsu.app` cover URLs; the previous allowlist rejected every current Kitsu cover.
- Anime detail backdrops now prefer a validated Kitsu wide cover and otherwise use the anime's own poster.
- Recommendation cards use the Kitsu cover when available, otherwise center-crop the existing poster; catalog poster cards remain unchanged.

## 0.3.132
- Resolve Kitsu mappings through Shikimori's actual `malId` field; Shikimori IDs and MyAnimeList IDs are no longer treated as interchangeable.
- Persist resolved MAL IDs, report records without a MAL ID separately, and keep Kitsu requests serial with shared pacing and bounded Retry-After handling.
- Prefer Kitsu's `large` cover variant and allow larger validated image responses; recommendation cards fall back to poster imagery if a banner URL cannot be proxied.

## 0.3.131
- Harden Kitsu banner imports with exact-ID mapping checks, conservative request pacing, bounded retries, partial-failure reporting, and smaller resumable UI batches.
- Serve Kitsu cover images through a same-origin, host/path-allowlisted image proxy; recommendation cards fall back to posters instead of showing an indefinite skeleton when artwork is unavailable.

# Что изменено в документации YUME

## YUME v0.2.0 — страница аниме и метаданные каталога

- Добавлены горизонтальная лента кадров Shikimori и увеличенный просмотр с сохранением пропорций; скриншоты загружаются по запросу и не добавляются в постоянную схему D1.
- На странице аниме улучшено отображение баннера; выводятся студия и количество вышедших серий, если источник предоставляет эти данные.
- Из блока «Видео» убран поясняющий текст, кнопки «Трейлер» и «Смотреть аниме» сохранены.
- В админ-панель добавлено пакетное обновление метаданных уже сохранённого каталога с прогрессом; оно не добавляет и не удаляет тайтлы.
- Обновлён номер версии приложения до 0.2.0.


Дата редакции: 22 октября 2026 г.

## Политика конфиденциальности

- Добавлена обработка страны IP через Cloudflare и объяснено поведение VPN/неопределённого country code.
- Разъяснено, что отсутствие сохранения IP в таблице каталога D1 не означает отсутствия провайдерских журналов.
- Обновлена архитектура: Cloudflare Workers/D1 вместо будущего Selectel как будто уже выбранной инфраструктуры. Договорные данные и сроки хранения отмечены для проверки.
- Уточнено, что язык, тема, списки и флаг уведомления хранятся в localStorage текущего браузера.
- Удалена формулировка, будто Яндекс Метрика уже используется: в проверенном коде интеграция не обнаружена.
- VK ID / Яндекс ID, реклама, Premium, полная регистрация и история просмотров описаны как неактивные/будущие функции.
- Отдельно выделены вопросы локализации, трансграничной передачи и уведомления Роскомнадзора.
- Добавлены обязательные поля оператора, адрес, контакт и фактический домен.

## Другие документы

- Информация для правообладателей приведена к текущему продукту: каталог метаданных и встроенные трейлеры, без заявления о работающем плеере полных серий.
- Рекламная документация помечена как план, не как активная функция.
- Добавлены техническое описание геофильтра, инвентаризация браузерного хранилища и предпусковой чек-лист.
- Старые веточные заметки обозначены как исторические материалы, а не публичные документы.

## Обязательные решения до публикации

1. Указать юридически точные сведения оператора, адрес, email и фактический домен.
2. Подтвердить договор, логи, регионы и сроки обработки у Cloudflare; получить решение по локализации/трансграничной передаче.
3. Проверить каждый ID территориального списка по конкретному акту/объекту ограничения.
4. Заменить placeholder-страницы юридических текстов в UI на утверждённые документы.
5. Получить заключение российского юриста по фактической схеме до запуска.
