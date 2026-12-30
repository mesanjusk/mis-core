import PropTypes from 'prop-types';
import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

/**
 * The old address of a page that now lives somewhere else; keeps the query.
 *
 * Visited routes stay mounted (KeepAliveOutlet), where <Navigate> would only
 * fire on the first visit and show an empty page on the next. The location key
 * is new on every visit.
 */
export default function MovedTo({ to }) {
  const navigate = useNavigate();
  const { key, search } = useLocation();

  useEffect(() => {
    const [path, query = ''] = to.split('?');
    const params = new URLSearchParams(search);
    new URLSearchParams(query).forEach((value, name) => params.set(name, value));
    const joined = params.toString();
    navigate(joined ? `${path}?${joined}` : path, { replace: true });
  }, [navigate, to, search, key]);

  return null;
}

MovedTo.propTypes = { to: PropTypes.string.isRequired };
