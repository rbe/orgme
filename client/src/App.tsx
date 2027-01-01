import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { Layout } from "./core/components/Layout.tsx";
import { Today } from "./calendar/views/Today.tsx";
import { Todos } from "./todos/views/Todos.tsx";
import { Timeline } from "./calendar/views/Timeline.tsx";
import { Calendar } from "./calendar/views/Calendar.tsx";
import { EntityManager } from "./entities/views/EntityManager.tsx";
import { EntityDetail } from "./entities/views/EntityDetail.tsx";
import { RecycleBin } from "./entities/views/RecycleBin.tsx";
import { Settings } from "./settings/views/Settings.tsx";
import { AiSettings } from "./settings/views/AiSettings.tsx";
import { Notes } from "./journal/views/Notes.tsx";
import { SubsystemPage } from "./subsystems/views/SubsystemPage.tsx";
import { Invoices } from "./invoices/views/Invoices.tsx";

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Layout />}>
          <Route index element={<Navigate to="/today" replace />} />
          <Route path="today" element={<Today />} />
          <Route path="todos" element={<Todos />} />
          <Route path="notes" element={<Notes />} />
          <Route path="calendar" element={<Calendar />} />
          <Route path="timeline" element={<Timeline />} />
          <Route path="entities" element={<EntityManager />} />
          <Route path="entity/:id" element={<EntityDetail />} />
          <Route path="invoices" element={<Invoices />} />
          <Route path="subsystems/:name/*" element={<SubsystemPage />} />
          <Route path="recycle" element={<RecycleBin />} />
          <Route path="settings" element={<Settings />} />
          <Route path="settings/ai" element={<AiSettings />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}
