import { useNavigate } from 'react-router-dom';
import ItemWindow from '../Components/items/ItemWindow';
import { ROUTES } from '../constants/routes';

/** The Add Item page: the item window on its own, back to Home when it closes. */
export default function AddItem() {
  const navigate = useNavigate();
  return <ItemWindow onClose={() => navigate(ROUTES.HOME)} />;
}
