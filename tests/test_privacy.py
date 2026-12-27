"""The privacy policy, and the promises in it that the pages must keep."""


def page(client, path):
    response = client.get(path)
    assert response.status_code == 200
    return response.get_data(as_text=True)


def test_privacy_page_describes_this_site(client):
    text = page(client, '/privacy')
    assert '<h1>Privacy Policy</h1>' in text
    assert 'webvpython.org' in text
    assert 'App Engine' not in text  # this site runs on Cloud Run


def test_policy_names_everyone_who_delivers_files(client):
    text = page(client, '/privacy')
    for name in ('Google', 'Cloudflare', 'jsDelivr'):  # the last one: Python for wasm programs
        assert name in text


def test_home_page_links_to_the_policy(client):
    assert 'href="/privacy"' in page(client, '/')


def test_home_page_has_no_analytics(client):
    # The policy says "We don't use analytics or advertising cookies."
    text = page(client, '/')
    assert 'googletagmanager' not in text
    assert 'gtag(' not in text
