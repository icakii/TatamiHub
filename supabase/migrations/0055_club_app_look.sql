-- How the app looks for a club: 'washi' (cream paper with the kanji
-- backdrop, the default) or 'clean' (white and light blue, no backdrop).
-- Spartak asked for clean. (clubs.theme is the website's jsonb settings.)
alter table clubs add column if not exists app_look text not null default 'washi'
  check (app_look in ('washi', 'clean'));
update clubs set app_look = 'clean' where slug = 'spartak';
