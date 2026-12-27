"""Google returns a sign-in to the address where it started, so this site never
needs to pass one on to another address."""
import base64
import json

import pytest
import requests
from authlib.integrations.base_client import OAuthError

from src import auth


@pytest.fixture
def google(mocker):
    google = mocker.MagicMock()
    mocker.patch.dict(auth.authNamespace, {'oauth': mocker.MagicMock(google=google)})
    return google


def state(host):
    return base64.b64encode(json.dumps({'dstHost': host, 'salt': 'x'}).encode()).decode()


def arrive(client, **query):
    return client.get('/google/auth', query_string=query, base_url='https://beta.webvpython.org')


@pytest.mark.parametrize('host', ['not-ours.example', 'localhost.not-ours.example', 'www.glowscript.org', None])
def test_a_sign_in_is_never_passed_on(client, google, host):
    google.authorize_access_token.side_effect = OAuthError('mismatching_state')
    r = arrive(client, state=state(host), code='junk')
    assert (r.status_code, r.headers.get('Location')) == (302, '/')


@pytest.mark.parametrize('error', [OAuthError('mismatching_state'), requests.exceptions.ConnectionError('dropped')])
def test_a_failed_sign_in_goes_home_signed_out(client, google, error):
    google.authorize_access_token.side_effect = error
    r = arrive(client, state='junk', code='junk')
    assert (r.status_code, r.headers.get('Location')) == (302, '/')
    with client.session_transaction(base_url='https://beta.webvpython.org') as s:
        assert 'user' not in s


def test_a_good_sign_in_is_kept(client, google):
    google.authorize_access_token.return_value = {'userinfo': {'email': 'ann@example.edu'}}
    r = arrive(client, state='anything', code='good')
    assert (r.status_code, r.headers.get('Location')) == (302, '/')
    with client.session_transaction(base_url='https://beta.webvpython.org') as s:
        assert s['user'] == {'email': 'ann@example.edu'}


def test_google_is_asked_to_return_to_the_same_address(client, google, mocker):
    mocker.patch('src.routes.is_running_locally', return_value=False)
    google.authorize_redirect.return_value = 'ok'
    client.get('/google/login', base_url='https://beta.webvpython.org')
    args, kwargs = google.authorize_redirect.call_args
    assert args == ('https://beta.webvpython.org/google/auth',)
    assert 'state' not in kwargs    # authlib makes a random one and checks it on return
