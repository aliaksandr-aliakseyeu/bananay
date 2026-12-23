# Bananay Landing

Public marketing website for the Bananay logistics ecosystem.

Публичный маркетинговый сайт экосистемы логистических продуктов Bananay.

## Overview / Обзор

`bananay` is the main public-facing website that presents the Bananay platform, its role apps and landing pages for different product narratives such as benefits, apps, audience segments and platform value.

`bananay` это основной публичный сайт, который представляет платформу Bananay, связанные role apps и набор лендинговых страниц про преимущества, приложения, аудитории и ценность платформы.

## Stack / Стек

- Next.js 15
- React 19
- JavaScript
- Tailwind CSS 3
- next-intl
- Leaflet / react-leaflet

## Prerequisites / Требования

- Node.js `18+`
- npm
- Optional backend API URL for runtime config

## Environment Variables / Переменные окружения

Use `.env.example` as the base. All app URLs are `NEXT_PUBLIC_*` and are inlined at **build** time (local `.env` or Docker `ARG` / GitHub Actions build-args).

```env
NEXT_PUBLIC_API_URL=http://localhost:8000
NEXT_PUBLIC_APP_PRODUCER_URL=
NEXT_PUBLIC_APP_TRUCK_URL=
NEXT_PUBLIC_APP_HUB_URL=
NEXT_PUBLIC_APP_COURIER_URL=
NEXT_PUBLIC_APP_TRACKING_URL=
```

There is no runtime `/api/config` endpoint. Rebuild the image after changing these values.

Локально — `.env`, в Docker/CI — `--build-arg`. После смены значений нужен rebuild образа.

## Local Development / Локальный запуск

```bash
npm install
npm run dev
```

Default local URL: `http://localhost:3000`

## Scripts / Команды

```bash
npm run dev
npm run build
npm start
npm run lint
```

## Main Pages / Основные страницы

- `/[locale]`
- `/[locale]/about`
- `/[locale]/apps`
- `/[locale]/benefits`
- `/[locale]/for-whom`
- `/[locale]/how-it-works`
- `/[locale]/why-platform`
- `/[locale]/under-construction`

## i18n / Локализация

- The site uses locale-prefixed routes.
- Locales: `en`, `ru`
- Current default locale in routing: `en`
- Translation files live in `messages/`

## Project Structure / Структура проекта

- `app/[locale]/` - localized public pages
- `app/lib/services/config-service.js` - build-time public config (`NEXT_PUBLIC_*`)
- `Dockerfile` - build-args for production image
- `app/components/` - landing, layout, footer, header and shared UI
- `messages/` - translations
- `public/` - static assets

## Role App Links / Ссылки на role apps

This repository is the public entry point into the Bananay ecosystem and can link to:

- Producer app
- Driver app
- Distribution / hub app
- Courier app
- Delivery point / tracking app

Этот репозиторий является публичной точкой входа в экосистему Bananay и может ссылаться на:

- приложение производителя
- приложение водителя
- приложение РЦ / hub приложение
- приложение курьера
- приложение точек доставки / tracking

## Notes / Примечания

- Sibling app links are configured through `NEXT_PUBLIC_*` build-time env variables rather than hardcoded values.
- This repo is focused on public marketing content and does not contain a separate dashboard area.
