import {act, render, screen} from '@testing-library/react-native';

import ComposeProviders from '@components/ComposeProviders';
import {LocaleContextProvider} from '@components/LocaleContextProvider';
import OnyxListItemProvider from '@components/OnyxListItemProvider';

import createPlatformStackNavigator from '@libs/Navigation/PlatformStackNavigation/createPlatformStackNavigator';
import {setHasRadio} from '@libs/NetworkState';

import type {WorkspaceSplitNavigatorParamList} from '@navigation/types';

import WorkspaceInvoicesPage from '@pages/workspace/invoices/WorkspaceInvoicesPage';

import CONST from '@src/CONST';
import ONYXKEYS from '@src/ONYXKEYS';
import SCREENS from '@src/SCREENS';

import {PortalProvider} from '@gorhom/portal';
import {NavigationContainer} from '@react-navigation/native';
import Onyx from 'react-native-onyx';

import createRandomPolicy from '../utils/collections/policies';
import getOnyxValue from '../utils/getOnyxValue';
import * as TestHelper from '../utils/TestHelper';
import waitForBatchedUpdatesWithAct from '../utils/waitForBatchedUpdatesWithAct';

// The page is rendered without the app's tab navigator, where the not-found guard would read the Workspaces tab as unfocused.
jest.mock('@hooks/useIsWorkspacesTabFocused', () => () => true);

const POLICY_ID = 'ABCDEF1234567890';
const LOGIN = 'test@user.com';
const Stack = createPlatformStackNavigator<WorkspaceSplitNavigatorParamList>();

function renderPage() {
    return render(
        <ComposeProviders components={[OnyxListItemProvider, LocaleContextProvider]}>
            <PortalProvider>
                <NavigationContainer>
                    <Stack.Navigator initialRouteName={SCREENS.WORKSPACE.INVOICES}>
                        <Stack.Screen
                            name={SCREENS.WORKSPACE.INVOICES}
                            component={WorkspaceInvoicesPage}
                            initialParams={{policyID: POLICY_ID}}
                        />
                    </Stack.Navigator>
                </NavigationContainer>
            </PortalProvider>
        </ComposeProviders>,
    );
}

describe('WorkspaceInvoicesPage', () => {
    const mockFetch = TestHelper.setupGlobalFetchMock();

    beforeAll(() => {
        Onyx.init({keys: ONYXKEYS});
    });

    beforeEach(async () => {
        setHasRadio(true);
        await act(async () => {
            await Onyx.set(ONYXKEYS.NVP_PREFERRED_LOCALE, CONST.LOCALES.EN);
        });
        await TestHelper.signInWithTestUser();
        await act(async () => {
            await Onyx.set(ONYXKEYS.IS_LOADING_REPORT_DATA, false);
            await Onyx.set(`${ONYXKEYS.COLLECTION.POLICY}${POLICY_ID}`, {
                ...createRandomPolicy(1, CONST.POLICY.TYPE.TEAM),
                id: POLICY_ID,
                role: CONST.POLICY.ROLE.ADMIN,
                owner: LOGIN,
                employeeList: {[LOGIN]: {email: LOGIN, role: CONST.POLICY.ROLE.ADMIN}},
                outputCurrency: CONST.CURRENCY.USD,
                areInvoicesEnabled: true,
                pendingAction: null,
                errors: undefined,
            });
        });
        await waitForBatchedUpdatesWithAct();
        mockFetch.mockClear();
    });

    afterEach(async () => {
        await act(async () => {
            await mockFetch.resume();
            await Onyx.clear();
        });
        await waitForBatchedUpdatesWithAct();
    });

    it('keeps the invoice page on screen when it is opened again while the bank account refresh is still in flight', async () => {
        // Given a workspace already on the device, because the spinner used to replace the page whenever the bank account refresh started
        const companyWebsite = 'Company website';

        // When the page opens the first time and the server answers
        const firstRender = renderPage();
        await waitForBatchedUpdatesWithAct();
        await act(async () => {
            await mockFetch.resume();
        });
        await waitForBatchedUpdatesWithAct();
        expect(screen.getByText(companyWebsite)).toBeOnTheScreen();

        // When the page is opened again and the refresh has not answered yet
        mockFetch.pause();
        firstRender.unmount();
        renderPage();
        await waitForBatchedUpdatesWithAct();

        // Then the page stays on screen, because the refresh does not make the page unable to render
        expect((await getOnyxValue(ONYXKEYS.REIMBURSEMENT_ACCOUNT))?.isLoading).toBe(true);
        expect(screen.getByText(companyWebsite)).toBeOnTheScreen();
    });
});
