import {render} from 'preact';
import {LocationProvider, ErrorBoundary, Router, Route} from 'preact-iso';

import HomePage from './pages/HomePage.jsx';
import ContentPage from './pages/ContentPage.jsx';
import NotFoundPage from './pages/NotFoundPage.jsx';

export default async () => {
  render(<App />, document.body);
};

function CategoriesPage() {
  return <ContentPage type="category" />;
}

function App() {
  return (
    <LocationProvider>
      <s-app-nav>
        <s-link href="/">仪表盘</s-link>
        <s-link href="/categories">标签</s-link>
      </s-app-nav>
      <ErrorBoundary>
        <Router>
          <Route path="/" component={HomePage} />
          <Route path="/categories" component={CategoriesPage} />
          <Route path="/content/:type" component={ContentPage} />
          <Route default component={NotFoundPage} />
        </Router>
      </ErrorBoundary>
    </LocationProvider>
  );
}
