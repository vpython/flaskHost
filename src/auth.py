#
# Code for OAuth2 support for flask
#

from google.cloud import secretmanager

from flask import Flask, url_for, session, request, make_response, redirect
from flask import render_template, redirect
from authlib.integrations.flask_client import OAuth, OAuthError
from requests.exceptions import RequestException
import os

from . import app
from . import routes
from . import ndb_models as models
from . import session_key

CONF_URL = 'https://accounts.google.com/.well-known/openid-configuration'

# we need to create the oauth object lazily, this is a "cache" that let's us build the oauth object only when needed.
authNamespace = {}

def get_redirect_uri():
    # get the valid redirect URL from the datastore setting
    # get_base_url()
    base_url = routes.get_url_root()
    app.logger.info("Base URL:" + base_url)
    return base_url + 'google/auth'

#
# Robust way to check for running locally. Also easy to modify.
#
GRL = os.environ.get("GLOWSCRIPT_RUNNING_LOCALLY")
GRL = GRL and GRL.lower()        # let's keep it case insenstive
GRL = GRL not in (None, 'false')  # Anything but None or 'false'

# Deployed, the session key comes from Secret Manager (or src/flask_secret.py),
# and the app will not start without one; see src/session_key.py.
app.secret_key = session_key.choose_key(
    GRL,
    from_secret_manager=lambda: session_key.read_secret_manager(
        os.environ.get('GOOGLE_CLOUD_PROJECT') or 'glowscript', session_key.SECRET_NAME),
    from_file=session_key.read_key_file)

def fillAuthNamespace():
    """
    We've got to get the oath object lazily since the client_id and client_secret are stored in the cloud.
    """
    app.config.update(GOOGLE_CLIENT_ID=os.environ.get('OAUTH_CLIENT_ID'),
                      GOOGLE_CLIENT_SECRET=os.environ.get('OAUTH_CLIENT_SECRET'))

    oauth = OAuth(app)
    oauth.register(
        name='google',
        server_metadata_url=CONF_URL,
        client_kwargs={
            'scope': 'openid email profile'
        }
    )
    authNamespace['oauth'] = oauth
    return oauth

def is_logged_in():
    return ('user' in session) or (routes.is_running_locally())

def get_user_info():
    if routes.is_running_locally():
        return {'email': 'localuser@local.host'}

    return session.get('user') or {}

@app.route('/google/login')
def login():
    redirect_uri = get_redirect_uri()
    if routes.is_running_locally():
        session['user'] = {'email':'local@user'}
        return redirect('/')

    oauth = authNamespace.get('oauth') or fillAuthNamespace()
    return oauth.google.authorize_redirect(redirect_uri)


@app.route('/google/auth')
def auth():
    oauth = authNamespace.get('oauth') or fillAuthNamespace()
    try:
        token = oauth.google.authorize_access_token()
    except (OAuthError, RequestException) as err:
        # A reloaded page, a refused cookie, or no answer from Google. This sign-in
        # can't be finished, so send them home to start again.
        app.logger.warning("Sign-in failed: %s", type(err).__name__)
        return redirect('/')
    user = token['userinfo']

    session['user'] = user
    return redirect('/')


@app.route('/google/logout')
def logout():
    session.pop('user', None)
    return redirect('/')
