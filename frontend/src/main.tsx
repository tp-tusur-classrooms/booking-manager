import '@fontsource-variable/inter/index.css';
import { StrictMode, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes } from 'react-router';
import { Home, Layout, NotFound, RequireAuth, RequireRole } from './layout';
import { AdminPage } from './modules/admin';
import { EditBookingRoute } from './modules/bookings/edit';
import { BookingsPage } from './modules/bookings/page';
import { CatalogPage } from './modules/catalog';
import { LoginPage } from './modules/login';
import { RoomRoute } from './modules/room';
import { EditLessonRoute, NewLessonRoute } from './modules/schedule/form';
import { SchedulePage } from './modules/schedule/page';
import { useSession } from './session';
import './styles.css';

function App() {
  const restore = useSession((state) => state.restore);

  useEffect(() => {
    void restore();
  }, [restore]);

  return (
    <Routes>
      <Route path="login" element={<LoginPage />} />
      <Route element={<RequireAuth />}>
        <Route element={<Layout />}>
          <Route index element={<Home />} />
          <Route path="schedule" element={<SchedulePage />} />
          <Route element={<RequireRole role="user" />}>
            <Route path="rooms" element={<CatalogPage />} />
            <Route path="rooms/:roomId" element={<RoomRoute />} />
            <Route path="bookings" element={<BookingsPage />} />
            <Route path="bookings/:bookingId/edit" element={<EditBookingRoute />} />
          </Route>
          <Route element={<RequireRole role="admin" />}>
            <Route path="admin/*" element={<AdminPage />} />
            <Route path="schedule/new" element={<NewLessonRoute />} />
            <Route path="schedule/:lessonId/edit" element={<EditLessonRoute />} />
          </Route>
          <Route path="*" element={<NotFound />} />
        </Route>
      </Route>
    </Routes>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
);
