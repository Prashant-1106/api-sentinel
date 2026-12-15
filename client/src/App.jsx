import { useEffect, useState } from 'react';

function App() {
  const [backendStatus, setBackendStatus] = useState('Checking…');
  const [backendError, setBackendError] = useState('');

  useEffect(() => {
    let cancelled = false;

    fetch('/api/health')
      .then(async (response) => {
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
          throw new Error(data.message || `Backend returned HTTP ${response.status}`);
        }
        if (!cancelled) {
          setBackendStatus(data.message || 'Backend is running');
          setBackendError('');
        }
      })
      .catch((error) => {
        if (!cancelled) {
          setBackendStatus('Backend not reachable');
          setBackendError(error.message);
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="app">
      <header className="app-header">
        <h1>API Sentinel</h1>
        <p>API Monitoring Platform</p>
      </header>

      <main className="app-main">
        <section className="status-card" aria-label="Phase 1 status">
          <h2>Phase 1 is running</h2>
          <p className="success">React + Vite frontend is working.</p>
          <p>
            <strong>Backend:</strong> {backendStatus}
          </p>
          {backendError && <p className="error">{backendError}</p>}
          <p>Authentication, endpoints, monitoring, incidents, and charts come in later phases.</p>
        </section>
      </main>
    </div>
  );
}

export default App;
