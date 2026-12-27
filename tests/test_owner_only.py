"""Requests that change or copy someone's programs must come from the owner."""
from unittest.mock import MagicMock, patch

import pytest

COPY = '/api/user/owner/folder/MyPrograms/program/taken/option/%s/oldfolder/Private/oldprogram/secret'
FOLDER = '/api/user/owner/folder/Empty'
OWNER = 'owner@example.com'


@pytest.fixture
def db():
    """The database: owner has a public MyPrograms, an Empty folder, and a private folder."""
    folders = {'MyPrograms': MagicMock(isPublic=True), 'Empty': MagicMock(isPublic=True),
               'Private': MagicMock(isPublic=False)}
    secret = MagicMock(source='private source', screenshot=b'', datetime='2025-07-10')
    with patch('src.routes.db') as db:
        db.owner = MagicMock(email=OWNER, secret='owner-token')
        db.secret_program = secret
        db.get_user_byusername.side_effect = lambda name: db.owner if name == 'owner' else None
        db.folder.side_effect = lambda user, folder: folders.get(folder) if user == 'owner' else None
        db.program.side_effect = lambda user, folder, name: (
            secret if (user, folder, name) == ('owner', 'Private', 'secret') else None)
        db.programs.side_effect = lambda user, folder: [secret] if folder == 'Private' else []
        db.get_id.return_value = 'secret'
        yield db


def sign_in(mocker, email):
    mocker.patch('src.auth.is_logged_in', return_value=email is not None)
    mocker.patch('src.auth.get_user_info', return_value={'email': email} if email else None)


NOT_THE_OWNER = [
    pytest.param(None, None, id='signed out'),
    pytest.param(None, 'owner-token', id='signed out, with the token'),
    pytest.param('other@example.com', 'owner-token', id='someone else'),
    pytest.param(OWNER, None, id='owner, no token'),
    pytest.param(OWNER, 'wrong', id='owner, wrong token'),
]


def headers(token):
    return {'X-CSRF-Token': token} if token else {}


@pytest.mark.parametrize('option', ['copy', 'rename'])
@pytest.mark.parametrize('email,token', NOT_THE_OWNER)
def test_only_the_owner_can_copy_or_rename(client, mocker, db, email, token, option):
    sign_in(mocker, email)
    response = client.put(COPY % option, headers=headers(token))
    assert response.status_code == 401
    db.put_program.assert_not_called()
    db.delete_program.assert_not_called()


@pytest.mark.parametrize('email,token', NOT_THE_OWNER)
def test_only_the_owner_can_delete_a_folder(client, mocker, db, email, token):
    sign_in(mocker, email)
    response = client.delete(FOLDER, headers=headers(token))
    assert response.status_code == 401
    db.delete_folder.assert_not_called()


@pytest.mark.parametrize('option', ['copy', 'rename'])
def test_the_owner_can_copy_and_rename(client, mocker, db, option):
    sign_in(mocker, OWNER)
    response = client.put(COPY % option, headers=headers('owner-token'))
    assert response.status_code == 200
    db.put_program.assert_called_once()
    assert db.delete_program.called == (option == 'rename')


def test_the_owner_can_delete_an_empty_folder(client, mocker, db):
    sign_in(mocker, OWNER)
    assert client.delete(FOLDER, headers=headers('owner-token')).status_code == 200
    db.delete_folder.assert_called_once()


def test_an_unknown_user_is_refused_without_an_error(client, mocker, db):
    sign_in(mocker, 'other@example.com')
    response = client.delete('/api/user/nobody/folder/Empty', headers=headers('x'))
    assert response.status_code == 401


def test_refusals_do_not_log_email_addresses(client, mocker, db, capsys):
    sign_in(mocker, 'other@example.com')
    client.delete(FOLDER, headers=headers('x'))
    assert '@example.com' not in capsys.readouterr().out


# An administrator may look into other people's private folders, to recover programs. That
# must depend on who is LOOKING, not on who owns the folder.
ADMIN = 'basherwo@ncsu.edu'
LISTING = '/api/user/owner/folder/Private/program/'


@pytest.mark.parametrize('owner', [OWNER, ADMIN])
@pytest.mark.parametrize('viewer', [None, 'other@example.com'])
def test_strangers_cannot_list_a_private_folder(client, mocker, db, owner, viewer):
    db.owner.email = owner
    sign_in(mocker, viewer)
    response = client.get(LISTING)
    assert response.status_code == 200
    assert 'private folder' in response.json['error']
    assert 'programs' not in response.json


@pytest.mark.parametrize('viewer', [OWNER, ADMIN])
def test_owner_and_admin_can_list_a_private_folder(client, mocker, db, viewer):
    sign_in(mocker, viewer)
    assert [p['name'] for p in client.get(LISTING).json['programs']] == ['secret']
