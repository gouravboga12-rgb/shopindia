# ShopIndia React Native Mobile App

Standalone React Native application inside the `shopindia` repository, cleanly separated from the web frontend (`src/`) and backend API (`server/`).

## Directory Structure
- `src/api/` — HTTP client & API wrappers targeting the ShopIndia backend (`/api/...`)
- `src/assets/` — App icons, splash screens, and static images
- `src/components/` — Reusable React Native UI components (Product cards, Skeletons, Rx upload modal, Slot picker, Coupon selector)
- `src/constants/` — Theme tokens, colors, vertical definitions (`shop`, `quick`, `services`)
- `src/context/` — Global state providers (`AuthContext`, `CartContext` with `AsyncStorage`, `LocationContext`)
- `src/hooks/` — Data-fetching hooks (`useProducts`, `useCategories`, `useQuickDepartments`)
- `src/navigation/` — Stack & Bottom Tab navigators (`Home`, `Category`, `Orders`, `Cart`, `Account`)
- `src/screens/` — Feature screens grouped by domain (`auth`, `home`, `product`, `cart`, `orders`, `account`)
- `src/types/` — TypeScript interfaces matching backend payloads
- `src/utils/` — Formatters, storage helpers, and validators
