"""Flask REST API Application Entry Point for Cloud Resource Monitoring Dashboard."""

import sys
import types
from pathlib import Path

_here = Path(__file__).resolve().parent
try:
    import backend.config  # noqa: F401
except ModuleNotFoundError:
    if str(_here) not in sys.path:
        sys.path.insert(0, str(_here))
    _pkg = types.ModuleType("backend")
    _pkg.__path__ = [str(_here)]
    sys.modules["backend"] = _pkg

from flask import Flask, jsonify
from flask_cors import CORS

from backend.config import Config
from backend.routes.dashboard import dashboard_bp
from backend.routes.intelligence import intelligence_bp
from backend.routes.management import management_bp


def create_app() -> Flask:
    """Create and configure the Flask application."""
    app = Flask(__name__)
    CORS(app, resources={r"/api/*": {"origins": "*"}})

    app.register_blueprint(dashboard_bp)
    app.register_blueprint(intelligence_bp)
    app.register_blueprint(management_bp)

    @app.errorhandler(404)
    def not_found(_err):
        return jsonify({"error": "Endpoint not found"}), 404

    @app.errorhandler(500)
    def internal_error(err):
        return jsonify({"error": "Internal server error", "details": str(err)}), 500

    return app


app = create_app()

if __name__ == "__main__":
    app.run(host=Config.FLASK_HOST, port=Config.FLASK_PORT, debug=Config.FLASK_DEBUG)
