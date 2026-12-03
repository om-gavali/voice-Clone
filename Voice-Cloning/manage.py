#!/usr/bin/env python
"""Django's command-line utility for administrative tasks."""
import os
import sys
from pathlib import Path


def _ensure_virtualenv():
    """
    If run with a global Python outside this project's venv, automatically
    re-execute inside the project virtual environment where soundfile,
    rest_framework, torch, and maya2_native are installed.
    """
    if os.environ.get("_DJANGO_VENV_SWITCHED") == "1":
        return

    base_dir = Path(__file__).resolve().parent
    # Check for Windows (venv/Scripts/python.exe) and Unix (venv/bin/python)
    candidates = [
        base_dir / "venv" / "Scripts" / "python.exe",
        base_dir / "venv" / "bin" / "python",
    ]
    for venv_python in candidates:
        if venv_python.exists():
            try:
                if Path(sys.executable).resolve() != venv_python.resolve():
                    os.environ["_DJANGO_VENV_SWITCHED"] = "1"
                    import subprocess
                    code = subprocess.call([str(venv_python)] + sys.argv)
                    sys.exit(code)
            except KeyboardInterrupt:
                sys.exit(0)
            break


def main():
    """Run administrative tasks."""
    _ensure_virtualenv()

    os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'config.settings')
    try:
        from django.core.management import execute_from_command_line
    except ImportError as exc:
        raise ImportError(
            "Couldn't import Django. Are you sure it's installed and "
            "available on your PYTHONPATH environment variable? Did you "
            "forget to activate a virtual environment?"
        ) from exc
    execute_from_command_line(sys.argv)


if __name__ == '__main__':
    main()
