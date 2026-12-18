-- przewoźnik DHL (kurier DHL Parcel): reguły przewoźnika, harmonogram odbioru, „Przyjechał DHL”, status „Do realizacji DHL”.
-- Tylko addytywnie: nowa wartość enuma, żaden istniejący wiersz się nie zmienia (DHL BOX w Allegro zostaje przy ALLEGRO).
ALTER TYPE "Carrier" ADD VALUE 'DHL';
