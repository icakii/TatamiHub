-- A club's own equipment list for the app's store (null = the example
-- catalogue, filtered by store_items). Each entry: {"key", "name", and an
-- optional "options" list the buyer picks from}. No prices and no sizes:
-- the coach reads height and weight from the order and messages the price.
alter table clubs add column if not exists store_catalog jsonb
  check (store_catalog is null or jsonb_typeof(store_catalog) = 'array');

-- Spartak 14: the list the club sent on 2026-12-30.
update clubs
set store_enabled = true,
    store_catalog = '[
      {"key": "tracksuit-training", "name": "Клубен анцуг – тренировъчен (синьо-черен)"},
      {"key": "tracksuit-competition", "name": "Клубен анцуг – състезателен (синьо-бял)"},
      {"key": "club-windbreaker", "name": "Ветровка клубна"},
      {"key": "club-tee", "name": "Тениска клубна"},
      {"key": "club-puffer", "name": "Грейка клубна"},
      {"key": "club-shorts", "name": "Къси гащи клубни"},
      {"key": "club-backpack", "name": "Раница клубна"},
      {"key": "club-duffel", "name": "Сак клубен"},
      {"key": "bg-tracksuit", "name": "Анцуг на България"},
      {"key": "bg-windbreaker", "name": "Ветровка на България"},
      {"key": "bg-tee", "name": "Тениска на България"},
      {"key": "gi", "name": "Кимоно"},
      {"key": "pads-white", "name": "Бели протектори – състезателни"},
      {"key": "pads-hand", "name": "Протектори за ръце – тренировъчни", "options": ["Сини", "Червени"]},
      {"key": "pads-foot", "name": "Протектори за ходило", "options": ["Сини", "Червени"]},
      {"key": "pads-shin", "name": "Протектори за пищял", "options": ["Сини", "Червени"]},
      {"key": "mouthguard", "name": "Назъбник"},
      {"key": "belt-red", "name": "Червен състезателен колан"},
      {"key": "groin-guard", "name": "Бандаж мъжки"},
      {"key": "chest-guard", "name": "Нагръдник дамски"}
    ]'::jsonb
where slug = 'spartak';
