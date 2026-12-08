import FullscreenLoadingIndicator from '@components/FullscreenLoadingIndicator';

import useCurrentUserPersonalDetails from '@hooks/useCurrentUserPersonalDetails';
import {useIsReportLoadPending} from '@hooks/useInFlightRequests';
import useNetwork from '@hooks/useNetwork';
import useOnyx from '@hooks/useOnyx';
import useParentReportAction from '@hooks/useParentReportAction';
import usePermissions from '@hooks/usePermissions';
import useReportIsArchived from '@hooks/useReportIsArchived';
import useResponsiveLayout from '@hooks/useResponsiveLayout';
import {openReport} from '@libs/actions/Report';
import getComponentDisplayName from '@libs/getComponentDisplayName';
import getNonEmptyStringOnyxID from '@libs/getNonEmptyStringOnyxID';
import type {PlatformStackScreenProps} from '@libs/Navigation/PlatformStackNavigation/types';
import type {FlagCommentNavigatorParamList, SplitDetailsNavigatorParamList} from '@libs/Navigation/types';
import {getOriginalMessage, isDeletedAction, isMoneyRequestAction} from '@libs/ReportActionsUtils';
import {canAccessReport, hasExpensifyGuidesEmails} from '@libs/ReportUtils';

import NotFoundPage from '@pages/ErrorPage/NotFoundPage';

import CONST from '@src/CONST';
import ONYXKEYS from '@src/ONYXKEYS';
import SCREENS from '@src/SCREENS';
import type * as OnyxTypes from '@src/types/onyx';
import {isEmptyObject} from '@src/types/utils/EmptyObject';

import type {ComponentType} from 'react';
import type {OnyxEntry} from 'react-native-onyx';

import {guidedSetupAndTourStatusSelector} from '@selectors/Onboarding';
import React, {useEffect, useRef, useState} from 'react';

type WithReportAndReportActionOrNotFoundProps = PlatformStackScreenProps<
    FlagCommentNavigatorParamList & SplitDetailsNavigatorParamList,
    typeof SCREENS.DYNAMIC_FLAG_COMMENT | typeof SCREENS.SPLIT_DETAILS.DYNAMIC_ROOT
> & {
    report: OnyxTypes.Report;

    /** The reportAction from the current route */
    reportAction: OnyxTypes.ReportAction;

    /** The parent report if the current report is a thread and it has a parent */
    parentReport: OnyxEntry<OnyxTypes.Report>;

    parentReportAction: NonNullable<OnyxEntry<OnyxTypes.ReportAction>> | null;
};

type WithReportOrNotFoundImplProps<TProps extends WithReportAndReportActionOrNotFoundProps> = {
    WrappedComponent: ComponentType<TProps>;
} & TProps;

function WithReportOrNotFoundImpl<TProps extends WithReportAndReportActionOrNotFoundProps>({WrappedComponent, ...props}: WithReportOrNotFoundImplProps<TProps>) {
    const reportID = props.route.params.reportID;
    const reportActionID = props.route.params.reportActionID;
    const isSplitDetailsRoute = props.route.name === SCREENS.SPLIT_DETAILS.DYNAMIC_ROOT;
    const [report] = useOnyx(`${ONYXKEYS.COLLECTION.REPORT}${reportID}`);

    const [parentReport] = useOnyx(`${ONYXKEYS.COLLECTION.REPORT}${getNonEmptyStringOnyxID(report?.parentReportID)}`);
    const [reportLoadingState] = useOnyx(`${ONYXKEYS.COLLECTION.RAM_ONLY_REPORT_LOADING_STATE}${reportID}`);
    const [isLoadingReportData] = useOnyx(ONYXKEYS.IS_LOADING_REPORT_DATA);
    const [isLoadingApp] = useOnyx(ONYXKEYS.IS_LOADING_APP);
    const {isBetaEnabled} = usePermissions();
    const [conciergeReportID] = useOnyx(ONYXKEYS.CONCIERGE_REPORT_ID);
    const [conciergeChat] = useOnyx(`${ONYXKEYS.COLLECTION.REPORT}${conciergeReportID}`);
    const [guidedSetupAndTourStatus] = useOnyx(ONYXKEYS.NVP_ONBOARDING, {selector: guidedSetupAndTourStatusSelector});
    const [reportActions] = useOnyx(`${ONYXKEYS.COLLECTION.REPORT_ACTIONS}${reportID}`);
    const [introSelected] = useOnyx(ONYXKEYS.NVP_INTRO_SELECTED);
    const {accountID: currentUserAccountID} = useCurrentUserPersonalDetails();
    const [guideAccountIDs] = useOnyx(ONYXKEYS.DERIVED.GUIDE_ACCOUNT_IDS);
    const hasGuidesEmails = hasExpensifyGuidesEmails(Object.keys(report?.participants ?? {}).map(Number), guideAccountIDs);
    const {isOffline} = useNetwork();

    const parentReportAction = useParentReportAction(report);
    let linkedReportAction: OnyxEntry<OnyxTypes.ReportAction> = reportActions?.[`${reportActionID}`];
    const hasReportActions = !!reportActions;

    // Handle threads if needed
    if (!linkedReportAction?.reportActionID) {
        linkedReportAction = parentReportAction ?? undefined;
    }

    const splitTransactionID = linkedReportAction && isMoneyRequestAction(linkedReportAction) ? getOriginalMessage(linkedReportAction)?.IOUTransactionID : undefined;
    const [splitTransaction] = useOnyx(`${ONYXKEYS.COLLECTION.TRANSACTION}${getNonEmptyStringOnyxID(splitTransactionID)}`);
    const isDeletedSplitAction = !!linkedReportAction && isDeletedAction(linkedReportAction);
    // The container lives on SPLIT_REPORT_ID, so OpenApp and ReconnectApp omit it. Search only writes it into a snapshot.
    // This route reads the live transaction, and on a wide layout the chat screen that would have called openReport is not mounted.
    const isSplitDataMissing =
        isSplitDetailsRoute &&
        !!reportID &&
        !isDeletedSplitAction &&
        (isEmptyObject(report) || !linkedReportAction?.reportActionID || (!!splitTransactionID && isEmptyObject(splitTransaction)));
    const splitRecoveryKey = `${String(reportID)}:${String(reportActionID)}`;
    const isReportLoadPending = useIsReportLoadPending(reportID);
    const requestedSplitRecoveryKeyRef = useRef<string | undefined>(undefined);
    const narrowFetchedReportIDRef = useRef<string | undefined>(undefined);

    // Track whether the recovery OpenReport for this route has been observed in the queue and then settled.
    // Adjusted during render (same pattern as ReportNotFoundGuard) so the loader gate is render-synchronous without setState in an effect.
    const [trackedSplitKey, setTrackedSplitKey] = useState(splitRecoveryKey);
    const [hasSeenPendingSplitLoad, setHasSeenPendingSplitLoad] = useState(false);
    const [hasSplitRecoverySettled, setHasSplitRecoverySettled] = useState(false);
    if (trackedSplitKey !== splitRecoveryKey || isLoadingApp) {
        if (trackedSplitKey !== splitRecoveryKey) {
            setTrackedSplitKey(splitRecoveryKey);
        }
        if (hasSeenPendingSplitLoad) {
            setHasSeenPendingSplitLoad(false);
        }
        if (hasSplitRecoverySettled) {
            setHasSplitRecoverySettled(false);
        }
    } else if (isReportLoadPending) {
        if (!hasSeenPendingSplitLoad) {
            setHasSeenPendingSplitLoad(true);
        }
    } else if (hasSeenPendingSplitLoad && !hasSplitRecoverySettled) {
        setHasSplitRecoverySettled(true);
    }

    // pending is false on the render that dispatches OpenReport, and again before the queue write lands. Hold the loader until that request has been seen and then finishes.
    const isSplitRecoveryLoading = isSplitDataMissing && !isOffline && (isLoadingApp !== false || !hasSplitRecoverySettled);

    const {shouldUseNarrowLayout} = useResponsiveLayout();

    useEffect(() => {
        // A reset sets this true and wipes the transaction. Clear the one-shot guard so the next settled load can fetch again.
        // undefined means the flag has not been read yet, so do not fetch into a boot that is about to run OpenApp.
        if (isLoadingApp !== false) {
            if (isLoadingApp) {
                narrowFetchedReportIDRef.current = undefined;
                requestedSplitRecoveryKeyRef.current = undefined;
            }
            return;
        }

        // One OpenReport covers a narrow deeplink and a missing split container. A second call would replace the targeted action page.
        if (isSplitDataMissing && !isOffline) {
            if (requestedSplitRecoveryKeyRef.current === splitRecoveryKey) {
                return;
            }
            requestedSplitRecoveryKeyRef.current = splitRecoveryKey;
            openReport({
                reportID,
                reportActionID,
                introSelected,
                conciergeChat,
                hasReportActions,
                currentUserAccountID,
                isSelfTourViewed: guidedSetupAndTourStatus?.isSelfTourViewed,
                hasCompletedGuidedSetupFlow: guidedSetupAndTourStatus?.hasCompletedGuidedSetupFlow,
                // Opening split details from Search must not mark the DM read or clear a manual unread marker.
                shouldMarkAsRead: false,
                shouldKeepManualUnreadMarker: true,
            });
            return;
        }

        // A narrow deeplink does not open the parent report, so this route has to. Wide layout already did, except for the split case above.
        if (!shouldUseNarrowLayout || !reportID || (!isEmptyObject(report) && !isEmptyObject(linkedReportAction)) || narrowFetchedReportIDRef.current === reportID) {
            return;
        }
        narrowFetchedReportIDRef.current = reportID;
        openReport({
            reportID,
            introSelected,
            conciergeChat,
            hasReportActions,
            currentUserAccountID,
            isSelfTourViewed: guidedSetupAndTourStatus?.isSelfTourViewed,
            hasCompletedGuidedSetupFlow: guidedSetupAndTourStatus?.hasCompletedGuidedSetupFlow,
        });
    }, [
        conciergeChat,
        currentUserAccountID,
        guidedSetupAndTourStatus?.hasCompletedGuidedSetupFlow,
        guidedSetupAndTourStatus?.isSelfTourViewed,
        hasReportActions,
        introSelected,
        isLoadingApp,
        isOffline,
        isSplitDataMissing,
        linkedReportAction,
        report,
        reportActionID,
        reportID,
        shouldUseNarrowLayout,
        splitRecoveryKey,
    ]);

    // undefined means the app-loading flag has not been read yet. Treat that the same as loading so a reset does not flash not-found before OpenApp is queued.
    const isLoadingReport = (isLoadingReportData || isLoadingApp !== false) && !report?.reportID;
    const isLoadingReportAction = isEmptyObject(reportActions) || (reportLoadingState?.isLoadingInitialReportActions && isEmptyObject(linkedReportAction));
    const isReportArchived = useReportIsArchived(report?.reportID);
    const shouldHideReport = !isLoadingReport && !isSplitRecoveryLoading && (!report?.reportID || !canAccessReport(report, isBetaEnabled(CONST.BETAS.DEFAULT_ROOMS), hasGuidesEmails, isReportArchived));

    if ((isLoadingReport || isLoadingReportAction || isSplitRecoveryLoading) && !shouldHideReport) {
        return <FullscreenLoadingIndicator shouldUseGoBackButton />;
    }

    // Perform the access/not found checks
    // Be sure to avoid showing the not-found page while the parent report actions are still being read from Onyx. The parentReportAction will be undefined while it's being read from Onyx
    // and then linkedReportAction will either be a valid parentReportAction or an empty object. In the case of an empty object, then it's OK to show the not-found page.
    if (shouldHideReport || (parentReportAction !== undefined && isEmptyObject(linkedReportAction))) {
        return <NotFoundPage />;
    }

    return (
        <WrappedComponent
            {...(props as unknown as TProps)}
            report={report}
            parentReport={parentReport}
            reportAction={linkedReportAction}
            parentReportAction={parentReportAction}
        />
    );
}

export default function <TProps extends WithReportAndReportActionOrNotFoundProps>(WrappedComponent: ComponentType<TProps>): ComponentType<TProps> {
    function WithReportOrNotFound(props: TProps) {
        return (
            <WithReportOrNotFoundImpl
                WrappedComponent={WrappedComponent}
                {...props}
            />
        );
    }

    WithReportOrNotFound.displayName = `withReportOrNotFound(${getComponentDisplayName(WrappedComponent)})`;

    return WithReportOrNotFound;
}

export type {WithReportAndReportActionOrNotFoundProps};
