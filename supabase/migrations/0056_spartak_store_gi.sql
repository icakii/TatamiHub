-- Spartak sells kimonos too (sizes 100-190 cm, set in the app).
update clubs set store_items = array['gi', 'gloves', 'mouthguard'] where slug = 'spartak';
