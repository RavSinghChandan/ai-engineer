"""FastAPI application factory."""
from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.responses import JSONResponse
from cvmaker.api import routes_auth, routes_profile, routes_cv, routes_runs, routes_sources


@asynccontextmanager
async def lifespan(app: FastAPI):
    """App startup and shutdown."""
    # Startup
    yield
    # Shutdown


def create_app() -> FastAPI:
    """Create and configure the FastAPI app."""
    app = FastAPI(title="CV Maker", lifespan=lifespan)

    @app.get("/healthz")
    async def healthz():
        """Health check."""
        return JSONResponse({"ok": True})

    # Register route modules
    app.include_router(routes_auth.router)
    app.include_router(routes_profile.router)
    app.include_router(routes_cv.router)
    app.include_router(routes_runs.router)
    app.include_router(routes_sources.router)

    return app


app = create_app()
