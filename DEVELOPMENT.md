# How to set up your environment

This repository relies on scripts written in python. You'll need (some release) of python 3 installed on your system.

There is more than one way to do it in Python. We're going to show the simple approach for getting your environment working to run chapters on your own machine.


1. set up a virtual environment

```bash
python3 -m venv .venv
```

2. activate your venv

```bash
source .venv/bin/activate
```

3. install dependencies in your venv

```bash
pip3 install -r bin/requirements.txt
```

4. put the repo's `bin/` on your PATH so the `byoi-*` commands can be found (add this to your shell rc to keep it):

```bash
export PATH="$PWD/bin:$PATH"
```

(`byoi-rebuild` also creates its own venv in `bin/.venv` on first run, so steps 1-3 are optional for it.)

