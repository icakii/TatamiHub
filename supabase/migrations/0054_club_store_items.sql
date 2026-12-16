-- Which catalogue items a club's store shows (null = all of them).
alter table clubs add column if not exists store_items text[];
update clubs set store_items = array['gloves', 'mouthguard'] where slug = 'spartak';
