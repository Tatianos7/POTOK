import FoodSearch from './FoodSearch';

// The legacy bookmarked route opens the same picker and basket as the diary.
export default function FavoritesProductsPage() {
  return <FoodSearch initialTab="favorites" />;
}
