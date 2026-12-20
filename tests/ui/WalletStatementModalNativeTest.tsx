/** Checks that the native statement WebView authenticates with a POST body and waits for the session token before loading. */
import {render, screen} from '@testing-library/react-native';

import type * as NativeWalletStatementModal from '@components/WalletStatementModal';

import ONYXKEYS from '@src/ONYXKEYS';
import type {Session} from '@src/types/onyx';

import type {WebViewProps} from 'react-native-webview';

import {View} from 'react-native';

const {default: WalletStatementModal} = jest.requireActual<typeof NativeWalletStatementModal>('../../src/components/WalletStatementModal/index.tsx');

const mockSessionKey = ONYXKEYS.SESSION;
const AUTH_TOKEN = 'SESSION_AUTH_TOKEN';
const STATEMENT_PAGE_URL = 'https://www.expensify.com/statement.php?period=202610';
const NEXT_STATEMENT_PAGE_URL = 'https://www.expensify.com/statement.php?period=202611';

type CapturedWebViewProps = {
    source?: WebViewProps['source'];
    incognito?: boolean;
};

const mockWebViewProps: {current: CapturedWebViewProps | undefined} = {current: undefined};
const mockSession: {current: Session | undefined} = {current: {authToken: AUTH_TOKEN, accountID: 1}};
const MockView = View;

jest.mock('react-native-webview', () => ({
    WebView: ({source, incognito}: CapturedWebViewProps) => {
        mockWebViewProps.current = {source, incognito};
        return <MockView testID="statement-webview" />;
    },
}));
jest.mock('@hooks/useOnyx', () => (key: string) => [key === mockSessionKey ? mockSession.current : undefined, {status: 'loaded'}]);
jest.mock('@hooks/usePersonalDetails', () => ({usePersonalDetailsByIDs: () => [undefined, {status: 'loaded'}]}));
jest.mock('@hooks/useDelegateAccountID', () => () => undefined);
jest.mock('@hooks/useThemeStyles', () => () => ({flex1: {}, fullScreenLoading: {}}));
jest.mock('@components/ActivityIndicator', () => () => <MockView testID="statement-loading-indicator" />);
jest.mock('@components/WalletStatementModal/walletNavigationUtils', () => jest.fn());

function renderModal() {
    return render(<WalletStatementModal statementPageURL={STATEMENT_PAGE_URL} />);
}

describe('WalletStatementModal on native', () => {
    beforeEach(() => {
        mockWebViewProps.current = undefined;
        mockSession.current = {authToken: AUTH_TOKEN, accountID: 1};
    });

    it('authenticates the statement page with the auth token in a POST body', () => {
        // Given a signed-in session and a statement page URL
        renderModal();

        // When the statement WebView loads
        const source = mockWebViewProps.current?.source;

        // Then it posts the auth token in the body instead of relying on a Cookie header or incognito mode
        expect(source).toEqual({
            uri: STATEMENT_PAGE_URL,
            method: 'POST',
            body: `authToken=${AUTH_TOKEN}`,
        });
        expect(mockWebViewProps.current?.incognito).toBeUndefined();
    });

    it('waits for the session token before rendering the WebView', () => {
        // Given a session that has not loaded its auth token yet
        mockSession.current = {accountID: 1};

        // When the statement modal mounts
        renderModal();

        // Then no WebView is rendered, so no unauthenticated statement request is sent
        expect(screen.queryByTestId('statement-webview')).toBeNull();
        expect(mockWebViewProps.current).toBeUndefined();
    });

    it('remounts the WebView when the statement period changes', () => {
        // Given a statement modal showing one period
        const {rerender} = renderModal();
        const firstWebView = screen.getByTestId('statement-webview');

        // When the modal renders a different period
        rerender(<WalletStatementModal statementPageURL={NEXT_STATEMENT_PAGE_URL} />);

        // Then the WebView is remounted with the new URL so the POST request is sent for the new period
        expect(screen.getByTestId('statement-webview')).not.toBe(firstWebView);
        expect(mockWebViewProps.current?.source).toMatchObject({
            uri: NEXT_STATEMENT_PAGE_URL,
            method: 'POST',
            body: `authToken=${AUTH_TOKEN}`,
        });
    });
});
