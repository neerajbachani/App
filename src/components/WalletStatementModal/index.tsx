import ActivityIndicator from '@components/ActivityIndicator';

import useDelegateAccountID from '@hooks/useDelegateAccountID';
import useOnyx from '@hooks/useOnyx';
import {usePersonalDetailsByIDs} from '@hooks/usePersonalDetails';
import useThemeStyles from '@hooks/useThemeStyles';

import CONST from '@src/CONST';
import ONYXKEYS from '@src/ONYXKEYS';

import type {WebViewMessageEvent, WebViewNavigation} from 'react-native-webview';
import type {ValueOf} from 'type-fest';

import {guidedSetupAndTourStatusSelector} from '@selectors/Onboarding';
import React, {useRef} from 'react';
import {StyleSheet, View} from 'react-native';
import {WebView} from 'react-native-webview';

import type {WalletStatementProps} from './types';

import handleWalletStatementNavigation from './walletNavigationUtils';

type WebViewMessageType = ValueOf<typeof CONST.WALLET.WEB_MESSAGE_TYPE>;

type WebViewNavigationEvent = WebViewNavigation & {type?: WebViewMessageType};

function WalletStatementModal({statementPageURL}: WalletStatementProps) {
    const styles = useThemeStyles();
    const [session] = useOnyx(ONYXKEYS.SESSION);
    const [conciergeReportID] = useOnyx(ONYXKEYS.CONCIERGE_REPORT_ID);
    const [introSelected] = useOnyx(ONYXKEYS.NVP_INTRO_SELECTED);
    const [guidedSetupAndTourStatus] = useOnyx(ONYXKEYS.NVP_ONBOARDING, {selector: guidedSetupAndTourStatusSelector});
    const isSelfTourViewed = guidedSetupAndTourStatus?.isSelfTourViewed;
    const hasCompletedGuidedSetupFlow = guidedSetupAndTourStatus?.hasCompletedGuidedSetupFlow;
    const [conciergePersonalDetails] = usePersonalDetailsByIDs([CONST.ACCOUNT_ID.CONCIERGE]);
    const delegateAccountID = useDelegateAccountID();

    const webViewRef = useRef<WebView>(null);

    const authToken = session?.authToken;

    // Wait for the session before loading the statement. Loading without the token requests an unauthenticated page that the backend answers with an empty body.
    if (!authToken) {
        return null;
    }

    const renderLoading = () => (
        <View style={[StyleSheet.absoluteFill, styles.fullScreenLoading]}>
            <ActivityIndicator size={CONST.ACTIVITY_INDICATOR_SIZE.LARGE} />
        </View>
    );

    const onMessage = (event: WebViewMessageEvent) => {
        let parsedData: WebViewNavigationEvent | null = null;
        try {
            parsedData = JSON.parse(event.nativeEvent.data) as WebViewNavigationEvent;
        } catch (error) {
            console.error('Error parsing message from WebView:', error);
            return;
        }
        if (!webViewRef.current || !parsedData) {
            return;
        }
        handleWalletStatementNavigation(
            conciergeReportID,
            introSelected,
            session?.accountID,
            isSelfTourViewed,
            hasCompletedGuidedSetupFlow,
            conciergePersonalDetails,
            delegateAccountID,
            parsedData.type,
            parsedData.url,
        );
    };

    // The statement page reads the auth token from the POST body. On Android a Cookie header is replaced by the
    // WebView's cookie jar when it already has cookies for the host, which loads the page unauthenticated and leaves it blank.
    // Remount when the period changes so the WebView sends the POST request for the new URL.
    return (
        <WebView
            key={statementPageURL}
            ref={webViewRef}
            originWhitelist={['https://*']}
            source={{
                uri: statementPageURL,
                method: 'POST',
                body: `authToken=${encodeURIComponent(authToken)}`,
            }}
            startInLoadingState
            renderLoading={renderLoading}
            onMessage={onMessage}
        />
    );
}

export default WalletStatementModal;
