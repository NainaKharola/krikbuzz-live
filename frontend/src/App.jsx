import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext.jsx';
import { MatchStreamProvider } from './hooks/useMatchStream.jsx';
import { AppLayout } from './layouts/AppLayout.jsx';
import { LandingPage } from './pages/LandingPage.jsx';
import { AuthPage } from './pages/AuthPage.jsx';
import { MatchCentrePage } from './pages/MatchCentrePage.jsx';
import { PredictionsPage } from './pages/PredictionsPage.jsx';
import { LeaderboardPage } from './pages/LeaderboardPage.jsx';
import { ChatPage } from './pages/ChatPage.jsx';
import { AskMatchPage } from './pages/AskMatchPage.jsx';

export default function App() {
  return (
    <AuthProvider>
      <MatchStreamProvider matchId="demo">
        <BrowserRouter>
          <Routes>
            <Route path="/" element={<LandingPage />} />
            <Route path="/auth" element={<AuthPage />} />

            <Route element={<AppLayout />}>
              <Route path="/live" element={<MatchCentrePage />} />
              <Route path="/predictions" element={<PredictionsPage />} />
              <Route path="/leaderboard" element={<LeaderboardPage />} />
              <Route path="/chat" element={<ChatPage />} />
              <Route path="/ask" element={<AskMatchPage />} />
            </Route>

            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
      </MatchStreamProvider>
    </AuthProvider>
  );
}
